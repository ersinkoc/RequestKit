import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const project = mkdtempSync(join(tmpdir(), 'requestkit-package-'));
const npm = process.env.npm_execpath;
const require = createRequire(import.meta.url);
const run = (args, env = process.env) => execFileSync(process.execPath, args, { cwd: project, env, stdio: 'inherit' });

try {
  execFileSync(process.execPath, [npm, 'pack', '--ignore-scripts', '--pack-destination', project], { cwd: root });
  const archives = readdirSync(project).filter(name => name.endsWith('.tgz'));
  if (archives.length !== 1) throw new Error('Expected one npm package archive');
  writeFileSync(join(project, 'package.json'), '{"private":true}');
  // npm can export a user setting as a flag that project installs reject.
  const installEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    name.toLowerCase() !== 'npm_config_allow_scripts'
  ));
  const reactPackages = ['react', '@types/react'].map(name => `${name}@${require(`${name}/package.json`).version}`);
  run([npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
    join(project, archives[0]), ...reactPackages], installEnv);

  for (const fixture of ['package-import.mts', 'package-require.cts', 'package-runtime.test.mjs']) {
    copyFileSync(join(root, 'tests', fixture), join(project, fixture));
  }
  run([join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--module', 'NodeNext',
    '--verbatimModuleSyntax', '--typeRoots', join(root, 'node_modules/@types'),
    '--types', 'node', 'package-import.mts', 'package-require.cts']);
  run(['--test', 'package-runtime.test.mjs']);
  const legacy = process.env.REQUESTKIT_COMPAT_NODE;
  if (legacy) execFileSync(legacy, ['--test', 'package-runtime.test.mjs'], { cwd: project, stdio: 'inherit' });
} finally {
  rmSync(project, { recursive: true, force: true });
}
