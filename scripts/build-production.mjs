import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'release/loa-runtime');

if (existsSync(out)) {
  rmSync(out, { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });

execSync('npm run build', { cwd: root, stdio: 'inherit' });

cpSync(join(root, 'dist'), join(out, 'dist'), { recursive: true });
cpSync(join(root, 'server/mobile/static'), join(out, 'mobile-static'), { recursive: true });

const bundleOpts = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  external: ['ws'],
  sourcemap: false,
};

await build({
  entryPoints: [join(root, 'runtime/launcherEntry.ts')],
  outfile: join(out, 'launcher.mjs'),
  ...bundleOpts,
});

await build({
  entryPoints: [join(root, 'runtime/stopRuntimeEntry.ts')],
  outfile: join(out, 'stop.mjs'),
  ...bundleOpts,
});

const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
writeFileSync(
  join(out, 'package.json'),
  `${JSON.stringify(
    {
      name: 'legends-of-arena-runtime',
      private: true,
      type: 'module',
      version: rootPkg.version,
      dependencies: {
        ws: rootPkg.dependencies.ws,
      },
    },
    null,
    2
  )}\n`
);

writeFileSync(
  join(out, 'version.json'),
  `${JSON.stringify(
    {
      name: 'Legends of the Arena',
      version: rootPkg.version,
      builtAt: new Date().toISOString(),
    },
    null,
    2
  )}\n`
);

const licensePath = join(root, 'LICENSE');
if (existsSync(licensePath)) {
  cpSync(licensePath, join(out, 'LICENSE'));
}

execSync('npm install --omit=dev', { cwd: out, stdio: 'inherit' });

console.log(`Production runtime: ${out}`);
console.log(`Launch: node ${join(out, 'launcher.mjs')}`);