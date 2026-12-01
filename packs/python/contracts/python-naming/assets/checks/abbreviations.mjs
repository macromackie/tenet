/** Find each declared name that holds a listed abbreviation as one of its words. */
import { isTestPath, runCheck } from './lib/index.mjs';
import { ABBREVIATIONS } from './abbreviation-words.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder, splitWords } from './split-words.mjs';

/**
 * The fixtures pytest itself declares. A test parameter with one of these names asks pytest for
 * that fixture, so pytest owns the name and the test only reads it.
 */
const PYTEST_FIXTURES = new Set([
  'cache', 'capfd', 'capfdbinary', 'caplog', 'capsys', 'capsysbinary', 'doctest_namespace', 'monkeypatch', 'pytestconfig', 'pytester',
  'record_property', 'record_testsuite_property', 'record_xml_attribute', 'recwarn', 'request', 'testdir', 'tmp_path', 'tmp_path_factory', 'tmpdir',
  'tmpdir_factory',
]);

/**
 * The declared names of one source that hold an abbreviation. A parameter of test code that
 * names a fixture of pytest is pytest's name, not the author's, and is left out.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const isTest = isTestPath({ file: source.path });

  return readDeclarations({ source }).flatMap(({ kind, name, offset }) => {
    const isFixture = isTest && kind === 'parameter' && PYTEST_FIXTURES.has(name);
    const abbreviation = isDunder({ name }) || isFixture ? undefined : splitWords({ name }).find((word) => ABBREVIATIONS.has(word));

    return abbreviation === undefined ? [] : [{ label: `spell out \`${abbreviation}\` in \`${name}\` as \`${ABBREVIATIONS.get(abbreviation)}\``, offset }];
  });
}

await runCheck({ inspect });
