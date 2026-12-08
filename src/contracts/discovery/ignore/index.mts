/** Pure TypeScript `.gitignore` parser and matcher. */
export { isIgnoredByRules } from './is-ignored-by-rules.mts';
export { type IgnoreRule, parseGitignore } from './parse-gitignore.mts';
export { readIgnoreFile } from './read-ignore-file.mts';
