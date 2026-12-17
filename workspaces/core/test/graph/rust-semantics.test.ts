import { expect } from "bun:test";
import { Effect } from "effect";
import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";
import { fixture, scenario } from "../tools/probe.ts";

const graphFor = Effect.fnUntraced(function* (lib: string, files: Record<string, string> = {}) {
  const root = yield* fixture({
    "Cargo.toml": '[package]\nname="app"\nversion="0.1.0"',
    "src/lib.rs": lib,
    ...files,
  });
  return yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
});
const path = "src/lib.rs";

scenario(
  "negation, literals and ignored syntax leave only evaluated macro arguments",
  function* () {
    const graph = yield* graphFor(`
    use serde_json::{json as object, Value};
    macro_rules! hidden { () => { bad!(); unsafe { fake() } } }
    fn f<'a>(x: &'a str) {
      if !ok() || !(x != "🙃") {} while !ready() {} match !x { _ => {} }
      /* /* nested!() */ fake!{} */ let _ = br##"bad!()"##;
      let _ = stringify!(unsafe { bad!(); std::fs::write("a", x) });
      object!({ (key()): [vec![format!("{}", std::fs::write("b", x)); count()]] });
      assert!(matches!(read(), Some(y) if valid(y)));
      tracing::info!(message = %describe(x));
      return !(ok());
    }`);
    const result = yield* graph.operations(path);
    expect(result.gaps).toEqual([]);
    const ops = result.value?.operations ?? [];
    expect(ops.filter((o) => o.kind === "fs-write")).toHaveLength(1);
    expect(ops.some((o) => o.kind === "unsafe-block" || o.target === "Some")).toBe(false);
    expect(ops.map((o) => o.target)).toEqual(
      expect.arrayContaining(["key", "count", "valid", "describe", "read"]),
    );
  },
);

scenario("shadowing, raw names, OUT_DIR and bounded trees preserve distinct sites", function* () {
  const prefix = 'macro_rules! json { () => {} } fn f() { let _ = "😀"; ';
  const deep = "(".repeat(65) + "x" + ")".repeat(65);
  const lib =
    prefix +
    'json!(); r#if!{}; custom::json![]; include!(concat!(env!("OUT_DIR"), "/gen.rs")); vec![' +
    deep +
    "]; }";
  const graph = yield* graphFor(lib);
  const { issues } = yield* graph.imports(path);
  expect(issues.map((i) => i.column)).toEqual(
    ["json!", "r#if!", "custom::json!", "include!", "vec!"].map(
      (name) => lib.indexOf(name, prefix.length) + 1,
    ),
  );
  expect(issues[3]?.origin).toBe("cargo_out_dir");
  expect(issues[4]?.detail).toContain("limit");
});

scenario("structural, type, test and executable edges have separate projections", function* () {
  const graph = yield* graphFor(
    `
    #[path = "other.rs"] pub mod a; pub use a::Bar; pub fn f() {}
    #[cfg(test)] mod tests { use super::*; fn run() { f(); } }`,
    {
      "src/other.rs": "use super::f; pub struct Bar; pub fn call() { f() }",
    },
  );
  const root = yield* graph.imports(path);
  expect(root.gaps).toEqual([]);
  expect(root.value.filter((e) => e.usage === "structural").map((e) => e.to)).toEqual([
    "src/other.rs",
    "src/other.rs",
  ]);
  expect(root.value.some((e) => e.usage === "test")).toBe(true);
  expect((yield* graph.operations(path)).gaps).toEqual([]);
  expect((yield* graph.reverse("src/other.rs")).value).toContain(path);
  expect((yield* graph.runtimeComponents(".")).value).toEqual([]);
});

scenario(
  "type arguments and calls inside macro trees retain their distinct dependencies",
  function* () {
    const graph = yield* graphFor("mod a; mod b;", {
      "src/a.rs": `use crate::b::{run as invoke, Arg};
      fn f(a: Option<Arg>) { let _ = clap::value_parser!(Arg); json!({"answer": invoke()}); }`,
      "src/b.rs": "use crate::a::*; pub struct Arg; pub fn run(){ f(None); }",
    });
    const edges = yield* graph.imports("src/a.rs");
    expect(edges.gaps).toEqual([]);
    expect(edges.value.filter((e) => e.usage === "type").map((e) => e.specifier)).toContain(
      "crate::b::Arg",
    );
    expect(edges.value.filter((e) => e.usage === "runtime").map((e) => e.to)).toContain("src/b.rs");
    expect((yield* graph.runtimeComponents(".")).value).toEqual([["src/a.rs", "src/b.rs"]]);
  },
);

scenario(
  "an imported item can share the crate name without swallowing qualified paths",
  function* () {
    const graph = yield* graphFor(
      'use anyhow::{anyhow, Result}; fn f() -> anyhow::Result<()> { anyhow::bail!("{}", anyhow!("error")); }',
    );
    const result = yield* graph.imports(path);
    expect(result.gaps).toEqual([]);
    expect(result.value.filter((e) => e.reference).map((e) => e.specifier)).toEqual([
      "anyhow::Result",
    ]);
    const broken = yield* graphFor("fn f(){ vec![(1]]; }");
    expect((yield* broken.imports(path)).gaps.join()).toContain("unbalanced delimiters");
  },
);

scenario("argument and let bindings shadow imports only in their scope", function* () {
  const graph = yield* graphFor("mod a; mod b;", {
    "src/a.rs": "use super::b::run; fn f(run: fn()) { run() } fn g() { let run = || 1; run(); }",
    "src/b.rs": "pub fn run() { super::a::g() }",
  });
  const imports = yield* graph.imports("src/a.rs");
  expect(imports.gaps).toEqual([]);
  expect(imports.value.map((e) => e.usage)).toEqual(["structural"]);
  expect((yield* graph.runtimeComponents(".")).value).toEqual([]);
});

scenario(
  "test descendants and build scripts stay out of a cross-crate runtime cycle",
  function* () {
    const graph = yield* graphFor(
      "use peer::go; #[cfg(test)] mod checks; pub fn start() { go() }",
      {
        "src/checks.rs": "use super::*; fn run() { start() }",
        "build.rs": "fn main(){ peer::go() }",
        "peer/Cargo.toml": '[package]\nname="peer"\nversion="0.1.0"',
        "peer/src/lib.rs": "pub fn go() { app::start() }",
      },
    );
    const tests = yield* graph.imports("src/checks.rs");
    expect(tests.value.map((e) => e.usage)).toEqual(["test", "test"]);
    expect((yield* graph.imports("build.rs")).value.map((e) => e.usage)).toEqual(["build"]);
    expect((yield* graph.runtimeComponents(".")).value).toEqual([["peer/src/lib.rs", path]]);
  },
);

scenario(
  "local tuple bindings and inherited external types do not imply a parent call",
  function* () {
    const graph = yield* graphFor(
      "use reqwest::Method; mod child; pub use child::work; fn run() { let (work, _) = pair(); work(); }",
      {
        "src/child.rs": "use super::Method; pub fn work() { let _ = Method::GET; }",
      },
    );
    const root = yield* graph.imports(path);
    expect(root.value.filter((e) => e.usage === "runtime")).toHaveLength(0);
    const child = yield* graph.imports("src/child.rs");
    expect(child.gaps).toEqual([]);
    expect(child.value.find((e) => e.reference)?.external).toBe(true);
    expect((yield* graph.reverse(path)).value).toContain("src/child.rs");
  },
);

scenario("format, assertion, logging and error macros preserve evaluated arguments", function* () {
  const graph = yield* graphFor(
    "use anyhow::bail; fn run() {\n" +
      'println!("{}", one()); eprintln!("{n}", n=two()); write!(out(), "{}", three());\n' +
      'writeln!(out(), "{}", four()); assert_eq!(five(), six(), "{}", seven());\n' +
      'debug_assert_ne!(eight(), nine()); tracing::warn!(n=?ten()); bail!("{}", eleven()); }',
  );
  const result = yield* graph.operations(path);
  expect(result.gaps).toEqual([]);
  expect(result.value?.operations.map((o) => o.target)).toEqual([
    "one",
    "two",
    "out",
    "three",
    "out",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
  ]);
});

scenario("nested super paths resolve and ambiguous wildcard imports stay unresolved", function* () {
  const graph = yield* graphFor(
    "mod left; mod right; mod outer { mod inner { use super::super::left::*; use super::super::right::*; fn run(){ f(); } } }",
    {
      "src/left.rs": "pub fn f(){}",
      "src/right.rs": "pub fn f(){}",
    },
  );
  const result = yield* graph.imports(path);
  expect(result.value.filter((e) => e.specifier.startsWith("super")).map((e) => e.to)).toEqual([
    "src/left.rs",
    "src/right.rs",
  ]);
  expect(result.gaps.join()).toContain("Ambiguous Rust wildcard f");
  expect(result.value.find((e) => e.reference)?.to).toBeNull();
});
