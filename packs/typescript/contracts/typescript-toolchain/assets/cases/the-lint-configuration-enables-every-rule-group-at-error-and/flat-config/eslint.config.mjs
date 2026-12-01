import js from '@eslint/js';

export default [
  js.configs.all,
  {
    rules: {
      // The scripts print reports to standard output.
      'no-console': 'off',
    },
  },
];
