import {
  Visitor,
  type Program,
  type VisitorObject,
  type CatchClause,
  type Expression,
  type Function as FunctionNode,
  type ArrowFunctionExpression,
} from "oxc-parser";
import type { FunctionComplexity as Score } from "./decode.ts";
import type { Source } from "./source.ts";
import { failureChecks } from "./failure-tests.ts";
type Checks = ReturnType<typeof failureChecks>;

export type FunctionComplexity = typeof Score.Type;
type FunctionLike = FunctionNode | ArrowFunctionExpression;

function score(source: Source, node: FunctionLike, parent: number | null) {
  const { line, column } = source.at(node.start);
  const endLine = source.at(node.end - 1).line;
  return {
    name: source.enclosing(node.start),
    column,
    parent,
    line,
    endLine,
    lines: endLine - line + 1,
    markupLines: 0,
    branches: 0,
    maxDepth: 0,
    weightedNesting: 0,
    awaits: 0,
    awaitsInBranches: 0,
    delegatedYields: 0,
    delegatedYieldsInBranches: 0,
    decisionDepth: 0,
    switchCases: 0,
    logicalBranches: 0,
    broadCatches: 0,
    messageSwitches: 0,
  };
}

type Handler = { name: string | undefined; discriminated: boolean };
class Frame {
  readonly handlers: Handler[] = [];
  readonly conditions: Expression[] = [];
  retry = false;
  depth = 0;
  readonly markup = new Set<number>();
  logicalDepth = 0;
  constructor(
    readonly result: ReturnType<typeof score>,
    readonly index: number,
  ) {}

  branch(logical = false) {
    if (logical) {
      this.logicalDepth++;
      this.result.logicalBranches++;
    }
    this.depth++;
    this.result.branches++;
    this.result.maxDepth = Math.max(this.depth, this.result.maxDepth);
    this.result.weightedNesting += this.depth;
    this.result.decisionDepth = Math.max(this.result.decisionDepth, this.depth - this.logicalDepth);
  }

  enterCatch(node: CatchClause) {
    this.branch();
    const name = node.param?.type === "Identifier" ? node.param.name : undefined;
    this.handlers.push({ name, discriminated: false });
  }

  exitCatch() {
    if (!this.handlers.pop()?.discriminated) this.result.broadCatches++;
    this.depth--;
  }

  inCondition(offset: number) {
    const test = this.conditions.at(-1);
    return test && test.start <= offset && offset < test.end;
  }
}

function conditions(current: () => Frame | undefined, checks: Checks): VisitorObject {
  function enter(test: Expression, discriminant = false) {
    checks.test(test, current()?.result, discriminant);
    current()?.conditions.push(test);
  }
  const exit = () => current()?.conditions.pop();
  function branch(node: { test: Expression }) {
    current()?.branch();
    enter(node.test);
  }
  function end() {
    const frame = current();
    if (frame) frame.depth--;
    exit();
  }
  return {
    IfStatement: branch,
    "IfStatement:exit": end,
    ConditionalExpression: branch,
    "ConditionalExpression:exit": end,
    WhileStatement: branch,
    "WhileStatement:exit": end,
    DoWhileStatement: branch,
    "DoWhileStatement:exit": end,
    LogicalExpression(node) {
      current()?.branch(true);
      current()?.conditions.push(node);
      if (node.operator !== "??") checks.test(node.left, current()?.result);
    },
    "LogicalExpression:exit"() {
      end();
      const frame = current();
      if (frame) frame.logicalDepth--;
    },
    SwitchStatement(node) {
      enter(node.discriminant, true);
    },
    "SwitchStatement:exit": exit,
    ForStatement(node) {
      current()?.branch();
      if (node.test) enter(node.test);
    },
    "ForStatement:exit"(node) {
      const frame = current();
      if (frame) frame.depth--;
      if (node.test) exit();
    },
  };
}

function hygiene(current: () => Frame | undefined, checks: Checks): VisitorObject {
  return {
    CatchClause(node) {
      checks.visitor.CatchClause(node);
      current()?.enterCatch(node);
    },
    "CatchClause:exit"(node) {
      checks.visitor["CatchClause:exit"]?.(node);
      current()?.exitCatch();
    },
    ThrowStatement() {
      const handler = current()?.handlers.at(-1);
      if (handler) handler.discriminated = true;
    },
    Identifier(node) {
      const frame = current();
      const handler = frame?.handlers.at(-1);
      const test = frame?.conditions.at(-1);
      if (test?.type === "LogicalExpression" && test.operator === "??") return;
      if (handler && handler.name === node.name && frame?.inCondition(node.start))
        handler.discriminated = true;
    },
    ReturnStatement(node) {
      const frame = current();
      if (frame?.retry && node.argument) checks.test(node.argument, frame.result);
    },
    AwaitExpression() {
      const frame = current();
      if (!frame) return;
      frame.result.awaits++;
      if (frame.depth) frame.result.awaitsInBranches++;
    },
    YieldExpression(node) {
      const frame = current();
      if (!frame || !node.delegate) return;
      frame.result.delegatedYields++;
      if (frame.depth) frame.result.delegatedYieldsInBranches++;
    },
  };
}

function flow(current: () => Frame | undefined, checks: Checks): VisitorObject {
  function branch() {
    current()?.branch();
  }
  function exit() {
    const frame = current();
    if (frame) frame.depth--;
  }
  return {
    ForInStatement: branch,
    "ForInStatement:exit": exit,
    ForOfStatement: branch,
    "ForOfStatement:exit": exit,
    SwitchCase() {
      const frame = current();
      if (frame) frame.result.switchCases++;
      branch();
    },
    "SwitchCase:exit": exit,
    ...conditions(current, checks),
    ...hygiene(current, checks),
  };
}

export function measure(source: Source, program: Program) {
  const checks = failureChecks(source);
  const frames: Frame[] = [];
  const results: FunctionComplexity[] = [];
  function enter(node: FunctionLike) {
    const frame = new Frame(score(source, node, frames.at(-1)?.index ?? null), results.length);
    frame.retry = checks.enter(node, frame.result);
    frames.push(frame);
    results.push(frame.result);
  }
  function exit() {
    checks.exit();
    const frame = frames.pop();
    if (frame) frame.result.markupLines = frame.markup.size;
  }
  function markup(node: { start: number; end: number }) {
    const frame = frames.at(-1);
    if (!frame) return;
    const end = source.at(node.end - 1).line;
    for (let line = source.at(node.start).line; line <= end; line++) frame.markup.add(line);
  }
  new Visitor({
    ...checks.visitor,
    JSXOpeningElement: markup,
    JSXClosingElement: markup,
    JSXOpeningFragment: markup,
    JSXClosingFragment: markup,
    JSXText: markup,
    FunctionDeclaration: enter,
    "FunctionDeclaration:exit": exit,
    FunctionExpression: enter,
    "FunctionExpression:exit": exit,
    ArrowFunctionExpression: enter,
    "ArrowFunctionExpression:exit": exit,
    ...flow(() => frames.at(-1), checks),
  }).visit(program);
  return { complexity: results, failureTests: checks.finish() };
}
