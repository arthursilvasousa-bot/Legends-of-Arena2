import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const buildDeb = args.has('--deb') || (!args.has('--portable') && args.size === 0);
const buildPortable = args.has('--portable') || (!args.has('--deb') && args.size === 0);

const distMeta = JSON.parse(readFileSync(join(root, 'packaging/distribution-version.json'), 'utf8'));
const nodeMeta = JSON.parse(readFileSync(join(root, 'packaging/linux/node-dist.json'), 'utf8'));
const outLinux = join(root, 'release/linux');
mkdirSync(outLinux, { recursive: true });

execSync('npm run build:production', { cwd: root, stdio: 'inherit' });
execSync('node scripts/fetch-node-linux.mjs', { cwd: root, stdio: 'inherit' });

const runtimeSrc = join(root, 'release/loa-runtime');
const nodeSrc = join(root, 'packaging/cache/node-linux-x64');

await build({
  entryPoints: [join(root, 'packaging/linux/firewallCliEntry.ts')],
  outfile: join(runtimeSrc, 'firewall-setup.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  sourcemap: false,
});

const licensesDir = join(runtimeSrc, 'licenses');
mkdirSync(licensesDir, { recursive: true });
cpSync(join(nodeSrc, 'LICENSE'), join(licensesDir, 'NODE-LICENSE'), { force: true });
cpSync(join(runtimeSrc, 'node_modules/ws/LICENSE'), join(licensesDir, 'WS-LICENSE'), { force: true });
writeFileSync(
  join(licensesDir, 'NOTICE.txt'),
  `Legends of the Arena — asset and game credits remain with the student project authors.\n` +
    `Third-party: Node.js (${nodeMeta.version}), ws WebSocket library.\n` +
    `No additional license is asserted for game art in this packaging manifest.\n`
);

const iconSource = join(
  root,
  'public/characters/adao/special_3_time_transcending_fist/charge_strip_frame_01.png'
);
const iconStaging = join(root, 'packaging/cache/icon-256.png');
cpSync(iconSource, iconStaging);

function assembleTree(targetRoot) {
  if (existsSync(targetRoot)) rmSync(targetRoot, { recursive: true, force: true });
  mkdirSync(targetRoot, { recursive: true });
  for (const entry of readdirSync(runtimeSrc)) {
    cpSync(join(runtimeSrc, entry), join(targetRoot, entry), { recursive: true });
  }
  cpSync(nodeSrc, join(targetRoot, 'node'), { recursive: true });
}

const manifest = [];

if (buildPortable) {
  const portableName = 'Legends-of-the-Arena-Linux-x64-Portable';
  const portableRoot = join(outLinux, portableName);
  assembleTree(join(portableRoot, 'app'));
  cpSync(nodeSrc, join(portableRoot, 'node'), { recursive: true });

  cpSync(join(root, 'packaging/linux/templates/portable-play.sh'), join(portableRoot, 'Play Legends of the Arena.sh'));
  cpSync(
    join(root, 'packaging/linux/templates/portable-play-mobile-lan.sh'),
    join(portableRoot, 'Play Legends of the Arena (Mobile LAN).sh')
  );
  cpSync(join(root, 'packaging/linux/templates/portable-stop.sh'), join(portableRoot, 'Stop Legends of the Arena.sh'));
  cpSync(
    join(root, 'packaging/linux/templates/portable-firewall-setup.sh'),
    join(portableRoot, 'Configure Mobile LAN Firewall.sh')
  );
  chmodSync(join(portableRoot, 'Play Legends of the Arena.sh'), 0o755);
  chmodSync(join(portableRoot, 'Play Legends of the Arena (Mobile LAN).sh'), 0o755);
  chmodSync(join(portableRoot, 'Stop Legends of the Arena.sh'), 0o755);
  chmodSync(join(portableRoot, 'Configure Mobile LAN Firewall.sh'), 0o755);

  writeFileSync(
    join(portableRoot, 'README.txt'),
    readFileSync(join(root, 'packaging/linux/README-portable.txt'), 'utf8')
  );

  const tarPath = join(outLinux, `${portableName}.tar.gz`);
  execSync(`tar -czf ${JSON.stringify(tarPath)} -C ${JSON.stringify(outLinux)} ${JSON.stringify(portableName)}`, {
    stdio: 'inherit',
  });
  const size = statSync(tarPath).size;
  manifest.push({ artifact: tarPath, kind: 'portable', bytes: size });
}

if (buildDeb) {
  const debRoot = mkdtempSync(join(tmpdir(), 'loa-deb-'));
  const opt = join(debRoot, 'opt/legends-of-the-arena');
  assembleTree(opt);

  mkdirSync(join(debRoot, 'usr/bin'), { recursive: true });
  for (const [src, dest] of [
    ['usr-bin-legends-of-the-arena.sh', 'legends-of-the-arena'],
    ['usr-bin-legends-mobile-lan.sh', 'legends-of-the-arena-mobile-lan'],
    ['usr-bin-legends-stop.sh', 'legends-of-the-arena-stop'],
  ]) {
    const p = join(debRoot, 'usr/bin', dest);
    cpSync(join(root, 'packaging/linux/templates', src), p);
    chmodSync(p, 0o755);
  }

  const fwDeb = join(debRoot, 'usr/bin/legends-of-the-arena-firewall');
  writeFileSync(
    fwDeb,
    `#!/bin/sh\nset -eu\nLOA_INSTALL_ROOT=/opt/legends-of-the-arena\nexec \"\${LOA_INSTALL_ROOT}/node/bin/node\" \"\${LOA_INSTALL_ROOT}/firewall-setup.mjs\"\n`
  );
  chmodSync(fwDeb, 0o755);

  mkdirSync(join(debRoot, 'usr/share/applications'), { recursive: true });
  cpSync(
    join(root, 'packaging/linux/legends-of-the-arena.desktop'),
    join(debRoot, 'usr/share/applications/legends-of-the-arena.desktop')
  );
  cpSync(
    join(root, 'packaging/linux/legends-of-the-arena-mobile-lan.desktop'),
    join(debRoot, 'usr/share/applications/legends-of-the-arena-mobile-lan.desktop')
  );

  for (const size of ['48x48', '256x256']) {
    const dir = join(debRoot, 'usr/share/icons/hicolor', size, 'apps');
    mkdirSync(dir, { recursive: true });
    cpSync(iconStaging, join(dir, 'legends-of-the-arena.png'));
  }

  const docDir = join(debRoot, 'usr/share/doc/legends-of-the-arena');
  mkdirSync(docDir, { recursive: true });
  writeFileSync(
    join(docDir, 'copyright'),
    `Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/\n` +
      `Upstream-Name: legends-of-the-arena\n` +
      `Source: Legends of the Arena student project\n\n` +
      `Files: *\n` +
      `Copyright: student authors (see in-game credits)\n` +
      `License: unknown (project assets; no license claimed in this package)\n\n` +
      `Files: node/*\n` +
      `Copyright: Joyent and Node contributors\n` +
      `License: MIT\n` +
      `See /opt/legends-of-the-arena/licenses/NODE-LICENSE\n`
  );
  writeFileSync(join(docDir, 'changelog'), `${distMeta.debianPackage} (${distMeta.version}) unstable; urgency=medium\n\n  * Linux distribution package (GAME-FEAT-02E-B)\n\n`);

  mkdirSync(join(debRoot, 'DEBIAN'), { recursive: true });
  writeFileSync(
    join(debRoot, 'DEBIAN/control'),
    `Package: ${distMeta.debianPackage}\n` +
      `Version: ${distMeta.version}\n` +
      `Architecture: amd64\n` +
      `Maintainer: ${distMeta.maintainer}\n` +
      `Depends: xdg-utils\n` +
      `Section: games\n` +
      `Priority: optional\n` +
      `Description: Legends of the Arena fighting game\n 2D arcade-style fighting game with local multiplayer and optional mobile LAN control.\n`
  );
  writeFileSync(
    join(debRoot, 'DEBIAN/postinst'),
    `#!/bin/sh\nset -e\nif command -v update-desktop-database >/dev/null 2>&1; then\n  update-desktop-database -q /usr/share/applications || true\nfi\nexit 0\n`
  );
  writeFileSync(
    join(debRoot, 'DEBIAN/postrm'),
    `#!/bin/sh\nset -e\nif command -v update-desktop-database >/dev/null 2>&1; then\n  update-desktop-database -q /usr/share/applications || true\nfi\nexit 0\n`
  );
  chmodSync(join(debRoot, 'DEBIAN/postinst'), 0o755);
  chmodSync(join(debRoot, 'DEBIAN/postrm'), 0o755);

  const debFile = join(outLinux, `${distMeta.debianPackage}_${distMeta.version}_amd64.deb`);
  const debCmd = existsSync('/usr/bin/fakeroot')
    ? `fakeroot dpkg-deb --build ${JSON.stringify(debRoot)} ${JSON.stringify(debFile)}`
    : `dpkg-deb --build ${JSON.stringify(debRoot)} ${JSON.stringify(debFile)}`;
  execSync(debCmd, { stdio: 'inherit' });
  rmSync(debRoot, { recursive: true, force: true });
  manifest.push({ artifact: debFile, kind: 'deb', bytes: statSync(debFile).size });
}

const manifestPath = join(outLinux, 'MANIFEST.json');
writeFileSync(manifestPath, `${JSON.stringify({ builtAt: new Date().toISOString(), node: nodeMeta.version, items: manifest }, null, 2)}\n`);

const sumsPath = join(outLinux, 'SHA256SUMS.txt');
const lines = [];
for (const item of manifest) {
  const hash = createHash('sha256').update(readFileSync(item.artifact)).digest('hex');
  lines.push(`${hash}  ${basename(item.artifact)}`);
  item.sha256 = hash;
}
writeFileSync(sumsPath, `${lines.join('\n')}\n`);
writeFileSync(manifestPath, `${JSON.stringify({ builtAt: new Date().toISOString(), node: nodeMeta.version, items: manifest }, null, 2)}\n`);

for (const item of manifest) {
  console.log(`${item.kind}: ${item.artifact} (${item.bytes} bytes) sha256=${item.sha256}`);
}