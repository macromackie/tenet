/**
 * The shared lib, tested directly: the tokenizer on inputs that trip naive scanners, and the
 * statement reader on blocks, branches, decorators and soft keywords.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findDefinitions, findImports, isTestPath, parseSource, readStringBody, splitArguments, tokenizeSource, walkStatements } from '../lib/index.mjs';

/** @param {string} text */
function kinds(text) {
  return tokenizeSource({ text }).map((token) => `${token.kind}:${token.value}`);
}

/** @param {string} text */
function strings(text) {
  return tokenizeSource({ text }).filter((token) => token.kind === 'string').map((token) => token.value);
}

describe('strings', () => {
  test('every prefix, in any case, starts a string', () => {
    const prefixes = ['r', 'u', 'R', 'U', 'f', 'F', 'b', 'B', 'br', 'Br', 'rB', 'RB', 'fr', 'Rf', 't', 'tr', 'Rt'];
    for (const prefix of prefixes) {
      assert.deepEqual(strings(`x = ${prefix}"a"\n`), [`${prefix}"a"`], prefix);
    }
    assert.equal(tokenizeSource({ text: 'x = rb"a"\n' }).find((token) => token.kind === 'string')?.prefix, 'rb');
  });

  test('a name that is not a prefix stays a name before a string', () => {
    assert.deepEqual(kinds('print("a")\n').slice(0, 3), ['name:print', 'operator:(', 'string:"a"']);
    assert.deepEqual(kinds('x = ab"a"\n').slice(2, 4), ['name:ab', 'string:"a"']);
  });

  test('triple quotes hold quotes, newlines and escaped triple quotes', () => {
    const text = 'x = """a "quoted" \'one\'\n""" + \'\'\'b\\\'\'\'c\'\'\'\n';
    assert.deepEqual(strings(text), ['"""a "quoted" \'one\'\n"""', "'''b\\'''c'''"]);
  });

  test('a raw string still ends only at an unescaped quote', () => {
    assert.deepEqual(strings('x = r"\\"" + r\'\\\\\'\n'), ['r"\\""', "r'\\\\'"]);
  });

  test('a backslash newline continues a single-quoted string', () => {
    assert.deepEqual(strings('x = "a\\\nb"\n'), ['"a\\\nb"']);
  });

  test('an f-string holds nested quotes of its own kind, braces and format specs', () => {
    const text = 'x = f"{a["k"]} {{literal}} {b!r:>{width}} {c:%H:%M} {d:{"<" if e else ">"}10}" + f\'{f\'{g}\'}\'\n';
    const found = strings(text);
    assert.equal(found.length, 2);
    assert.equal(found[0], 'f"{a["k"]} {{literal}} {b!r:>{width}} {c:%H:%M} {d:{"<" if e else ">"}10}"');
  });

  test('a triple-quoted f-string holds newlines inside a field', () => {
    assert.deepEqual(strings('x = f"""{\n  value\n}"""\ny = 1\n'), ['f"""{\n  value\n}"""']);
  });

  test('a lambda or dict inside an f-string field does not end it early', () => {
    assert.deepEqual(strings('x = f"{(lambda: 1)()} {({"a": 1})["a"]}"\n'), ['f"{(lambda: 1)()} {({"a": 1})["a"]}"']);
  });

  test('a string right after a keyword inside an f-string field is a string', () => {
    assert.deepEqual(strings('x = f\'({s}{"," if one else""})\'\ny = 1\n'), ['f\'({s}{"," if one else""})\'']);
  });

  test('a backslash before a brace in an f-string does not escape the brace', () => {
    assert.deepEqual(strings("x = rf'(\\{{)' + f'\\{y}'\nz = 1\n"), ["rf'(\\{{)'", "f'\\{y}'"]);
  });

  test('a named escape holds braces only in an f-string that is not raw', () => {
    assert.deepEqual(strings('x = f"\\N{BULLET} {y}" + rf"\\N{z}"\n'), ['f"\\N{BULLET} {y}"', 'rf"\\N{z}"']);
  });

  test('a comment marker inside a string is text, and a quote in a comment is text', () => {
    assert.deepEqual(kinds('x = "# no"  # it\'s a "comment"\n'), ['name:x', 'operator:=', 'string:"# no"', 'comment:# it\'s a "comment"', 'newline:\n']);
  });

  test('an unterminated string fails with a SourceError', () => {
    assert.throws(() => tokenizeSource({ text: 'x = "open\ny = 1\n' }), /unterminated string/u);
    assert.throws(() => tokenizeSource({ text: 'x = """open\n' }), /unterminated string/u);
    assert.throws(() => tokenizeSource({ text: 'x = f"{open"\n' }), /unterminated/u);
  });

  test('readStringBody gives the text between the quotes', () => {
    const [token] = tokenizeSource({ text: 'rb"""a"b"""\n' });
    assert.equal(token && readStringBody({ token }), 'a"b');
  });
});

describe('numbers and operators', () => {
  test('numbers of every form are one token', () => {
    for (const number of ['0x_FF', '0o17', '0b1010', '1_000', '3.14', '.5', '1e-3', '2.5E+10j', '10j', '1.']) {
      assert.deepEqual(kinds(`x = ${number}\n`).slice(2, 3), [`number:${number}`], number);
    }
  });

  test('the longest operator wins', () => {
    assert.deepEqual(kinds('a **= b // c -> d := e ... f != g\n').filter((entry) => entry.startsWith('operator')), ['operator:**=', 'operator://', 'operator:->', 'operator::=', 'operator:...', 'operator:!=']);
  });
});

describe('lines and indentation', () => {
  test('a backslash joins lines, and brackets join them implicitly', () => {
    const text = 'total = 1 + \\\n    2\nitems = [\n  1,\n\n  2,\n]\n';
    assert.equal(kinds(text).filter((entry) => entry.startsWith('newline')).length, 2);
    assert.equal(kinds(text).filter((entry) => entry.startsWith('indent')).length, 0);
  });

  test('indent and dedent follow logical lines, and blank or comment lines change nothing', () => {
    const text = 'if a:\n    b = 1\n\n# note\n        # deeper note\n    c = 2\nd = 3\n';
    assert.deepEqual(kinds(text).filter((entry) => /^(?:dedent|indent)/u.test(entry)), ['indent:', 'dedent:']);
  });

  test('a tab advances to the next multiple of eight', () => {
    assert.doesNotThrow(() => tokenizeSource({ text: 'if a:\n\tb = 1\n        c = 2\n' }));
  });

  test('an inconsistent dedent fails', () => {
    assert.throws(() => tokenizeSource({ text: 'if a:\n    b = 1\n  c = 2\n' }), /unindent/u);
  });

  test('a file without a final newline still ends its logical line and blocks', () => {
    assert.deepEqual(kinds('if a:\n    b').slice(-2), ['newline:', 'dedent:']);
  });

  test('lines and columns are 1-based', () => {
    const token = tokenizeSource({ text: 'a = 1\n  # c\nbb = 2\n' }).find((found) => found.value === 'bb');
    assert.deepEqual([token?.line, token?.column], [3, 1]);
  });
});

describe('statements', () => {
  const text = [
    'import os, a.b as ab',
    'from ..pkg import (x as y, z)',
    '',
    '@decorator',
    '@other.one(1)',
    'async def run(*, value: dict[str, int] = {"a": 1}) -> int:',
    '    """Doc."""',
    '    if value: return 1',
    '    elif value is None:',
    '        pass',
    '    else:',
    '        match value:',
    '            case {"a": 1}:',
    '                return 2',
    '            case _: return 3',
    '    try:',
    '        x = 1; y = 2',
    '    except* ValueError:',
    '        raise',
    '    finally:',
    '        match = 4',
    '',
    'class Box[T](Base, metaclass=Meta):',
    '    def __init__(self): ...',
    '',
  ].join('\n');
  const source = parseSource({ file: 'a.py', text });

  test('the reader finds top-level statements, decorators and branches', () => {
    assert.deepEqual(source.statements.map((statement) => statement.keyword), ['import', 'from', 'def', 'class']);
    const [, , run] = source.statements;
    assert.equal(run?.isAsync, true);
    assert.equal(run?.decorators.length, 2);
    assert.deepEqual(run?.body.map((statement) => statement.keyword), ['', 'if', 'try']);
    assert.deepEqual(run?.body[1]?.branches.map((statement) => statement.keyword), ['elif', 'else']);
    assert.deepEqual(run?.body[2]?.branches.map((statement) => statement.keyword), ['except', 'finally']);
    assert.equal(run?.endLine, 21);
  });

  test('match and case are keywords only where they head a block', () => {
    const keywords = [];
    walkStatements({ statements: source.statements, visit: ({ statement }) => keywords.push(statement.keyword) });
    assert.deepEqual(keywords.filter((keyword) => keyword === 'match' || keyword === 'case'), ['match', 'case', 'case']);
    assert.equal(keywords.filter((keyword) => keyword === '').length, 5);
  });

  test('definitions know their name, parameters, decorators and owner', () => {
    const found = findDefinitions({ source });
    assert.deepEqual(found.map((definition) => source.code[definition.name]?.value), ['run', 'Box', '__init__']);
    assert.deepEqual(found[0]?.decorators.map((decorator) => [decorator.name, decorator.open === -1]), [['decorator', true], ['other.one', false]]);
    assert.equal(found[1]?.open !== -1 && source.code[found[1].open]?.value, '(');
    assert.equal(found[2]?.owner?.keyword, 'class');
    const parts = splitArguments({ code: source.code, open: found[0]?.open ?? 0, partners: source.partners });
    assert.equal(parts.length, 2);
  });

  test('imports bind their local names', () => {
    assert.deepEqual(findImports({ source }).map((binding) => [binding.bound, binding.module, binding.name, binding.level]), [
      ['os', 'os', '', 0], ['ab', 'a.b', '', 0], ['y', 'pkg', 'x', 2], ['z', 'pkg', 'z', 2],
    ]);
  });

  test('test paths are named test files or files under a test folder', () => {
    assert.deepEqual(['tests/a.py', 'src/test_a.py', 'src/a_test.py', 'conftest.py', 'src/testing.py', 'src/attest.py'].map((file) => isTestPath({ file })), [true, true, true, true, false, false]);
  });
});
