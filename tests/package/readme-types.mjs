// Type-checks the README examples (readme-types.tsx, a consumer fixture, not executed)
// against the installed archive as an ES module with JSX, NodeNext and strict mode,
// with the React types pinned to the version used for development.
// Runs in the scratch project of scripts/check-package.mjs, which is CommonJS-scoped:
// the fixture goes into a "type": "module" subdirectory.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.OXOG_PACKAGE_ROOT
if (!root) throw new Error('OXOG_PACKAGE_ROOT is not set (run through scripts/check-package.mjs)')
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const reactTypes = JSON.parse(
  readFileSync(join(root, 'node_modules/@types/react/package.json'), 'utf8')
).version
execFileSync(
  npm,
  [
    'install',
    '--prefer-offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--no-package-lock',
    `@types/react@${reactTypes}`,
  ],
  { stdio: 'inherit' }
)

mkdirSync('readme-esm', { recursive: true })
writeFileSync(join('readme-esm', 'package.json'), '{"private":true,"type":"module"}')
copyFileSync(join(root, 'tests/package/readme-types.tsx'), join('readme-esm', 'readme-types.tsx'))
execFileSync(
  process.execPath,
  [
    join(root, 'node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--module',
    'NodeNext',
    '--moduleResolution',
    'NodeNext',
    '--skipLibCheck',
    'false',
    '--types',
    'node',
    '--typeRoots',
    join(root, 'node_modules/@types'),
    '--jsx',
    'react-jsx',
    '--lib',
    'es2022,dom,dom.iterable',
    join('readme-esm', 'readme-types.tsx'),
  ],
  { stdio: 'inherit' }
)
console.log(`README types ok (@types/react ${reactTypes})`)
