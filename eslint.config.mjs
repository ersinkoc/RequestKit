import reactHooks from 'eslint-plugin-react-hooks'
import { oxogConfig } from './eslint.base.mjs'

export default [
  // Browser globals: the client runs on fetch/XMLHttpRequest in browsers too.
  // tests/package/readme-types.tsx is a consumer fixture type-checked by tests/package/readme-types.mjs.
  ...oxogConfig({ browser: true, ignores: ['tests/package/**/*.tsx'] }),
  {
    // The classic hooks rules (rules-of-hooks, exhaustive-deps) for the React adapter
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
]
