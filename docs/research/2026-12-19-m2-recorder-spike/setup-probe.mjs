import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const probeSrc = join(here, 'probe');

function ensureDirLink(target, linkPath) {
  if (existsSync(linkPath) || isSymlink(linkPath)) {
    rmSync(linkPath, { recursive: true, force: true });
  }
  mkdirSync(dirname(linkPath), { recursive: true });
  try {
    symlinkSync(target, linkPath, 'dir');
  } catch {
    symlinkSync(target, linkPath, 'junction');
  }
}

function isSymlink(p) {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function createLocalArtifacts(root) {
  const localPkg = join(root, 'node_modules', 'local-pkg');
  mkdirSync(localPkg, { recursive: true });
  writeFileSync(
    join(localPkg, 'package.json'),
    JSON.stringify({ name: 'local-pkg', version: '1.0.0', main: 'index.cjs' }, null, 2) + '\n',
  );
  writeFileSync(
    join(localPkg, 'index.cjs'),
    "module.exports = { pkgFn() { return 'local-pkg-ok'; } };\n",
  );

  const localEsmPkg = join(root, 'node_modules', 'local-esm-pkg');
  mkdirSync(localEsmPkg, { recursive: true });
  writeFileSync(
    join(localEsmPkg, 'package.json'),
    JSON.stringify({ name: 'local-esm-pkg', version: '1.0.0', type: 'module', exports: './index.mjs' }, null, 2) + '\n',
  );
  writeFileSync(
    join(localEsmPkg, 'index.mjs'),
    "export function localEsmFn() { return 'local-esm-ok'; }\n",
  );

  ensureDirLink(resolve(root, 'packages', 'linked'), join(root, 'node_modules', 'linked'));
  ensureDirLink(resolve(root, 'src', 'real-dir'), join(root, 'src', 'link-dir'));
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

const args = process.argv.slice(2);
const targetArg = args[0];
if (!targetArg) {
  console.error('Usage: node setup-probe.mjs <target-dir> [--worktree <wt-dir>]');
  process.exit(1);
}
const target = resolve(targetArg);
const wtIdx = args.indexOf('--worktree');
const wtTarget = wtIdx >= 0 && args[wtIdx + 1] ? resolve(args[wtIdx + 1]) : null;

mkdirSync(target, { recursive: true });
cpSync(probeSrc, target, { recursive: true, force: true });
createLocalArtifacts(target);

if (!existsSync(join(target, '.git'))) {
  git(target, ['init']);
  git(target, ['config', 'user.name', 'Probe']);
  git(target, ['config', 'user.email', 'probe@example.com']);
}
git(target, ['add', '-A']);
if (git(target, ['status', '--porcelain']).trim() !== '') {
  git(target, ['commit', '-m', 'probe sync']);
}

if (wtTarget) {
  if (existsSync(wtTarget)) {
    rmSync(wtTarget, { recursive: true, force: true });
  }
  try {
    git(target, ['worktree', 'prune']);
  } catch {
    // ignore
  }
  try {
    git(target, ['branch', '-D', 'probe-wt']);
  } catch {
    // ignore
  }
  git(target, ['worktree', 'add', wtTarget, '-b', 'probe-wt']);
  createLocalArtifacts(wtTarget);
}
