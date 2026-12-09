/**
 * ESLint 9 (flat config) — без него `npm run lint` падает:
 * ESLint 9 больше не читает .eslintrc.* и требует eslint.config.js/.mjs.
 * Конфиги eslint-config-next@16 отдаются готовыми массивами flat-конфигов.
 * .mjs — чтобы писать import-синтаксисом (CJS require ругается no-require-imports).
 */
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

export default [
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'out/**',
      'build/**',
      'next-env.d.ts',
      'scripts/**',
    ],
  },
  ...nextCoreWebVitals,
  ...nextTypescript,
];
