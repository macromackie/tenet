/**
 * The shared lib's proof: the tokenizer on Rust's tricky literals and comments, the item finder,
 * the comment reader, the test-file finder and the manifest reader.
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { findAttributes, findItems, findTestSpans, parseManifest, parseSource, readComments, readTestFiles, SourceError, tokenizeSource } from '../lib/index.mjs';

/**
 * The kind and text of every token.
 * @param {string} text
 */
function kinds(text) {
  return tokenizeSource({ text }).map((token) => `${token.kind} ${token.value}`);
}

describe('tokenizeSource', () => {
  test('raw strings keep quotes and hashes inside', () => {
    assert.deepEqual(kinds('let a = r#"say "hi" // not a comment"#;'), [
      'identifier let', 'identifier a', 'punctuator =', 'string r#"say "hi" // not a comment"#', 'punctuator ;',
    ]);
    assert.deepEqual(kinds('r##"a "# b"##'), ['string r##"a "# b"##']);
    assert.deepEqual(kinds('r"\\"'), ['string r"\\"']);
  });

  test('byte strings, byte chars, C strings and raw byte strings', () => {
    assert.deepEqual(kinds('b"\\x00\\"" b\'\\\'\' c"text" br#"x"# cr"y"'), [
      'string b"\\x00\\""', "char b'\\''", 'string c"text"', 'string br#"x"#', 'string cr"y"',
    ]);
  });

  test('char literals are told from lifetimes and labels', () => {
    assert.deepEqual(kinds("fn f<'a>(x: &'a str) -> char { 'x' }"), [
      'identifier fn', 'identifier f', 'punctuator <', "lifetime 'a", 'punctuator >', 'punctuator (', 'identifier x',
      'punctuator :', 'punctuator &', "lifetime 'a", 'identifier str', 'punctuator )', 'punctuator ->', 'identifier char',
      'punctuator {', "char 'x'", 'punctuator }',
    ]);
    assert.deepEqual(kinds("'outer: loop { break 'outer; }").slice(0, 2), ["lifetime 'outer", 'punctuator :']);
    assert.deepEqual(kinds("['\\n', '\\'', '\\u{1F600}', '😀', '\"', 'static]"), [
      'punctuator [', "char '\\n'", 'punctuator ,', "char '\\''", 'punctuator ,', "char '\\u{1F600}'", 'punctuator ,',
      "char '😀'", 'punctuator ,', "char '\"'", 'punctuator ,', "lifetime 'static", 'punctuator ]',
    ]);
  });

  test('block comments nest, and doc comments are marked', () => {
    const tokens = tokenizeSource({ text: '/* a /* b */ still */ x /// doc\n//// plain\n//! inner\n/** block */ /*! inner */ /**/ /*** no */' });
    assert.deepEqual(tokens.map((token) => [token.kind, token.doc]), [
      ['comment', ''], ['identifier', ''], ['comment', 'outer'], ['comment', ''], ['comment', 'inner'], ['comment', 'outer'],
      ['comment', 'inner'], ['comment', ''], ['comment', ''],
    ]);
    assert.equal(tokens[0]?.value, '/* a /* b */ still */');
  });

  test('attributes, shebangs, raw identifiers, numbers and ranges', () => {
    assert.deepEqual(kinds('#![deny(x)]').slice(0, 3), ['punctuator #', 'punctuator !', 'punctuator [']);
    assert.deepEqual(kinds('#!/usr/bin/env run\nfn'), ['comment #!/usr/bin/env run', 'identifier fn']);
    const raw = tokenizeSource({ text: 'r#type' })[0];
    assert.equal(raw?.name, 'type');
    assert.deepEqual(kinds('0..=10 1.5e3f64 0xFF_u8 t.0.1 1.max(2)'), [
      'number 0', 'punctuator ..=', 'number 10', 'number 1.5e3f64', 'number 0xFF_u8', 'identifier t', 'punctuator .',
      'number 0', 'punctuator .', 'number 1', 'number 1', 'punctuator .', 'identifier max', 'punctuator (', 'number 2',
      'punctuator )',
    ]);
  });

  test('an unterminated literal is a source error with its line', () => {
    assert.throws(() => parseSource({ file: 'src/a.rs', text: 'fn a() {}\nlet s = "open;' }), (error) => error instanceof SourceError && error.message.startsWith('src/a.rs:2:'));
    assert.throws(() => tokenizeSource({ text: '/* /* */' }), SourceError);
  });
});

describe('findItems', () => {
  const text = [
    '//! Billing.',
    '#![forbid(unsafe_code)]',
    'pub(crate) mod invoice;',
    '/// A total.',
    '#[derive(Debug)]',
    '/// More.',
    'pub struct Total(pub u64);',
    'impl<T: Into<u64>> From<T> for Total { fn from(value: T) -> Self { Self(value.into()) } }',
    'impl Total { pub const fn cents(&self) -> u64 { self.0 } }',
    'pub unsafe extern "C" fn raw() {}',
    'static mut COUNT: u32 = 0;',
    'const LIMIT: Total = Total { 0: 1 };',
    'fn run() { let x = unsafe { 1 }; struct Inner; }',
    '#[cfg(test)]',
    'mod tests { #[test] fn adds() {} }',
  ].join('\n');
  const source = parseSource({ file: 'src/lib.rs', text });
  const items = findItems({ source });

  test('finds every item with kind, name, visibility and parent', () => {
    assert.deepEqual(items.map((item) => [item.kind, item.name, item.visibility, item.parent]), [
      ['mod', 'invoice', 'pub(crate)', -1], ['struct', 'Total', 'pub', -1], ['impl', 'Total', '', -1], ['fn', 'from', '', 2],
      ['impl', 'Total', '', -1], ['fn', 'cents', 'pub', 4], ['fn', 'raw', 'pub', -1], ['static', 'COUNT', '', -1],
      ['const', 'LIMIT', '', -1], ['fn', 'run', '', -1], ['struct', 'Inner', '', 9], ['mod', 'tests', '', -1], ['fn', 'adds', '', 11],
    ]);
    assert.equal(items[2]?.trait, 'From<T>');
    assert.deepEqual(items[6]?.qualifiers, ['unsafe', 'extern']);
  });

  test('keeps doc comments around attributes, and finds test spans and attributes', () => {
    assert.deepEqual(items[1]?.docs.map((token) => token.value), ['/// A total.', '/// More.']);
    assert.deepEqual(items[1]?.attributes.map((attribute) => attribute.name), ['derive']);
    assert.equal(findTestSpans({ items }).length, 2);
    assert.deepEqual(findAttributes({ source }).map((attribute) => [attribute.name, attribute.inner]), [
      ['forbid', true], ['derive', false], ['cfg', false], ['test', false],
    ]);
  });
});

describe('parseManifest', () => {
  test('reads tables, dotted keys, inline tables, arrays and comments', () => {
    const manifest = parseManifest({
      file: 'Cargo.toml',
      text: [
        '[workspace]',
        'members = [',
        '  "crates/*", # every crate',
        ']',
        '',
        '[workspace.lints.clippy]',
        'all = { level = "deny", priority = -1 }',
        '# Builders read better here.',
        'must_use_candidate = "allow"',
        'too_many_lines = "allow" # Tables are long.',
        '[[bin]]',
        "path = 'src/main.rs'",
        '[target."cfg(unix)".dependencies]',
        'libc.version = "0.2"',
        'text = """',
        'two "lines"\\u0021"""',
      ].join('\n'),
    });
    assert.deepEqual(manifest.value, {
      bin: [{ path: 'src/main.rs' }],
      target: { 'cfg(unix)': { dependencies: { libc: { version: '0.2' }, text: 'two "lines"!' } } },
      workspace: { lints: { clippy: { all: { level: 'deny', priority: -1 }, must_use_candidate: 'allow', too_many_lines: 'allow' } }, members: ['crates/*'] },
    });
    assert.deepEqual(manifest.entries.filter((entry) => entry.key.at(-1)?.endsWith('_lines') || entry.key.at(-1) === 'must_use_candidate').map((entry) => [entry.line, entry.comments]), [
      [9, ['Builders read better here.']], [10, ['Tables are long.']],
    ]);
  });

  test('a malformed manifest is a source error with its line', () => {
    assert.throws(() => parseManifest({ file: 'Cargo.toml', text: '[package]\nname = \n' }), /Cargo.toml:2:/u);
  });
});

describe('readComments', () => {
  test('adjacent line comments of one kind join, and markers are dropped', () => {
    const source = parseSource({ file: 'a.rs', text: '#!/usr/bin/env run\n// one\n// two\n/// doc\nfn a() {} // tail\n/* block\n * more */\n' });

    assert.deepEqual(readComments({ source }).map((comment) => [comment.doc, comment.lines.map((line) => line.text)]), [
      ['', ['one', 'two']], ['outer', ['doc']], ['', ['tail']], ['', ['block', 'more']],
    ]);
  });
});

describe('readTestFiles', () => {
  test('the files of cfg(test) module declarations and their children are test code', async () => {
    const scope = mkdtempSync(path.join(tmpdir(), 'rust-lib-'));

    try {
      mkdirSync(path.join(scope, 'src/parse/tests'), { recursive: true });
      writeFileSync(path.join(scope, 'src/lib.rs'), 'mod parse;\n');
      writeFileSync(path.join(scope, 'src/parse.rs'), 'pub fn a() {}\n\n#[cfg(test)]\nmod tests;\nmod other;\n');
      writeFileSync(path.join(scope, 'src/parse/tests.rs'), 'mod cases;\n');
      writeFileSync(path.join(scope, 'src/parse/tests/cases.rs'), '');
      writeFileSync(path.join(scope, 'src/parse/other.rs'), '');

      const isTest = await readTestFiles({ scope });

      assert.deepEqual(['src/lib.rs', 'src/parse.rs', 'src/parse/other.rs', 'src/parse/tests.rs', 'src/parse/tests/cases.rs', 'tests/a.rs'].map((file) => isTest(file)), [
        false, false, false, true, true, true,
      ]);
    } finally {
      rmSync(scope, { force: true, recursive: true });
    }
  });
});
