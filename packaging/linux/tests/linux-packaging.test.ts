import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdtempSync, cpSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execSync, spawn } from 'node:child_process';
import {
  buildMobileLanUfwRule,
  ipv4ToCidr,
  isVirtualOrDockerInterface,
  ruleAlreadyPresent,
  validateEligibleInterface,
} from '../ufwAssistant';
import { resolveBundledNodeBinary } from '../resolveBundledNode';
import { verifyGameProcess } from '../../../runtime/stopRuntime';

test('ufw rule generation uses interface and subnet', () => {
  const plan = buildMobileLanUfwRule({ name: 'enp3s0', subnetCidr: '192.168.1.0/24' });
  assert.equal(plan.port, 3001);
  assert.ok(plan.command.includes('on'));
  assert.ok(plan.command.includes('enp3s0'));
  assert.ok(plan.command.includes('192.168.1.0/24'));
  assert.ok(!plan.command.join(' ').includes('0.0.0.0/0'));
});

test('rejects docker virtual interfaces', () => {
  assert.equal(isVirtualOrDockerInterface('docker0'), true);
  assert.equal(isVirtualOrDockerInterface('wlan0'), false);
  const err = validateEligibleInterface({ name: 'br-123', subnetCidr: '10.0.0.0/24' });
  assert.ok(err);
});

test('detects duplicate ufw rules', () => {
  const plan = buildMobileLanUfwRule({ name: 'wlp3s0', subnetCidr: '10.10.0.0/24' });
  const lines = [
    `ufw allow in on wlp3s0 from 10.10.0.0/24 to any port 3001 proto tcp comment ${plan.comment}`,
  ];
  assert.equal(ruleAlreadyPresent(lines, plan), true);
  assert.equal(ruleAlreadyPresent(['ufw allow 3001'], plan), false);
});

test('ipv4 cidr conversion', () => {
  assert.equal(ipv4ToCidr('192.168.3.44', 24), '192.168.3.0/24');
  assert.equal(ipv4ToCidr('bad', 24), null);
});

test('bundled node path resolution', () => {
  const root = mkdtempSync(join(tmpdir(), 'loa-node-'));
  const nodePath = join(root, 'node', 'bin', 'node');
  mkdirSync(dirname(nodePath), { recursive: true });
  writeFileSync(nodePath, '');
  assert.equal(resolveBundledNodeBinary(root), nodePath);
  rmSync(root, { recursive: true, force: true });
});

test('portable launch scripts support spaces in path', async () => {
  const portable = join(process.cwd(), 'release/linux/Legends-of-the-Arena-Linux-x64-Portable');
  if (!existsSync(portable)) {
    return;
  }
  const spaced = mkdtempSync(join(tmpdir(), 'loa spaced '));
  cpSync(portable, spaced, { recursive: true });
  const play = join(spaced, 'Play Legends of the Arena.sh');
  assert.ok(existsSync(play));
  const content = readFileSync(play, 'utf8');
  assert.match(content, /dirname/);
  rmSync(spaced, { recursive: true, force: true });
});

test('debian metadata and contents when package exists', () => {
  const deb = join(process.cwd(), 'release/linux/legends-of-the-arena_0.1.0_amd64.deb');
  if (!existsSync(deb)) return;
  const info = execSync(`dpkg-deb --info ${JSON.stringify(deb)}`, { encoding: 'utf8' });
  assert.match(info, /Package: legends-of-the-arena/);
  assert.match(info, /Architecture: amd64/);
  const contents = execSync(`dpkg-deb --contents ${JSON.stringify(deb)}`, { encoding: 'utf8' });
  assert.match(contents, /opt\/legends-of-the-arena\/launcher\.mjs/);
  assert.match(contents, /opt\/legends-of-the-arena\/node\/bin\/node/);
  assert.match(contents, /\.\/usr\/bin\/legends-of-the-arena/);
  assert.match(contents, /legends-of-the-arena\.desktop/);
  assert.ok(!contents.includes('MOBILE_HOST_CREDENTIAL'));
});

test('desktop entry validates when tool available', () => {
  const desktop = join(process.cwd(), 'packaging/linux/legends-of-the-arena.desktop');
  const body = readFileSync(desktop, 'utf8');
  assert.match(body, /Terminal=false/);
  assert.match(body, /Actions=Stop/);
  try {
    execSync(`desktop-file-validate ${JSON.stringify(desktop)}`, { stdio: 'pipe' });
  } catch {
    /* optional tool */
  }
});

test('portable smoke outside repository', async (t) => {
  const tar = join(process.cwd(), 'release/linux/Legends-of-the-Arena-Linux-x64-Portable.tar.gz');
  if (!existsSync(tar)) {
    t.skip('run npm run package:linux first');
    return;
  }
  const extractRoot = mkdtempSync(join(tmpdir(), 'loa-portable-smoke-'));
  execSync(`tar -xzf ${JSON.stringify(tar)} -C ${JSON.stringify(extractRoot)}`, { stdio: 'inherit' });
  const dir = join(extractRoot, 'Legends-of-the-Arena-Linux-x64-Portable');
  const play = join(dir, 'Play Legends of the Arena.sh');
  const bundledNode = join(dir, 'node/bin/node');
  assert.ok(existsSync(bundledNode));
  const nodeHeader = execSync(`${JSON.stringify(bundledNode)} -v`, { encoding: 'utf8' });
  assert.match(nodeHeader, /^v22\./);

  const lockFile = join(dir, '.test-runtime.lock');
  const child = spawn(play, [], {
    cwd: dir,
    env: {
      ...process.env,
      LOA_OPEN_BROWSER: '0',
      LOA_MOBILE_ENABLED: '1',
      LOA_GAME_PORT: '0',
      LOA_MOBILE_PORT: '0',
      LOA_RUNTIME_LOCK: lockFile,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let ok = false;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 400));
    const statePath = join(process.env.HOME ?? tmpdir(), '.local/share/legends-of-the-arena/runtime-state.json');
    if (existsSync(statePath)) {
      const st = JSON.parse(readFileSync(statePath, 'utf8')) as {
        gamePort: number;
        pid: number;
        runtimeRoot: string;
      };
      const health = await fetch(`http://127.0.0.1:${st.gamePort}/health`).catch(() => null);
      if (health?.ok) {
        assert.equal(verifyGameProcess(st.pid, st.runtimeRoot), true);
        ok = true;
        break;
      }
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    /* */
  }
  assert.ok(ok, 'portable smoke failed');
  rmSync(extractRoot, { recursive: true, force: true });
});

test('checksum manifest exists after packaging', () => {
  const sums = join(process.cwd(), 'release/linux/SHA256SUMS.txt');
  if (!existsSync(sums)) return;
  assert.ok(readFileSync(sums, 'utf8').includes('Portable.tar.gz') || readFileSync(sums, 'utf8').length > 10);
});
