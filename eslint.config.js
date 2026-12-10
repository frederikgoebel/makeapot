import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // spreading a long array into arguments overflows the call stack (Safari first)
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.object.name='Math'] > SpreadElement",
          message: 'Math.min/max(...array) overflows the call stack on long arrays; use a loop.',
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(push|unshift|fromCharCode)$/] > SpreadElement[argument.type!='ArrayExpression']",
          message: 'push(...array) overflows the call stack on long arrays; use a loop.',
        },
      ],
    },
  },
  {
    // three.js objects (materials, geometries, textures) are mutable by design, and
    // react-three-fiber code updates them imperatively inside effects.
    files: ['src/components/viewport/**/*.{ts,tsx}'],
    rules: { 'react-hooks/immutability': 'off' },
  },
);
