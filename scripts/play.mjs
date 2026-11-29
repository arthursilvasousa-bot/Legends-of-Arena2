#!/usr/bin/env node
/**
 * Local play: Vite (game) + mobile host, shared Ctrl+C shutdown.
 * Credential stays in the mobile child process environment — never written for the browser bundle.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const gamePort = Number(process.env.LOA_GAME_PORT ?? 3000);
const mobilePort = Number(process.env.LOA_MOBILE_PORT ?? 3001);

async function detectLan() {
  const mod = await import(pathToFileURL(path.join(root, 'server/mobile/networkDetect.ts')).href);
  const candidates = mod.listEligibleIPv4();
  const primary = mod.pickPrimaryLanIPv4(candidates);
  return { candidates, primary };
}

function buildOrigins(lan, gPort, mPort) {
  const bases = [
    `http://127.0.0.1:${gPort}`,
    `http://localhost:${gPort}`,
    `http://127.0.0.1:${mPort}`,
    `http://localhost:${mPort}`,
  ];
  if (lan) {
    bases.push(`http://${lan}:${gPort}`, `http://${lan}:${mPort}`);
  }
  return [...new Set(bases)];
}

function waitForHealth(port, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch(`http://127.0.0.1:${port}/health`)
        .then((r) => (r.ok ? resolve() : schedule()))
        .catch(() => schedule());
    };
    const schedule = () => {
      if (Date.now() - start > timeoutMs) reject(new Error('Mobile host health timeout'));
      else setTimeout(tick, 250);
    };
    tick();
  });
}

const { candidates, primary: lan } = await detectLan();
const credential = randomBytes(32).toString('base64url');
const origins = buildOrigins(lan, gamePort, mobilePort);

const mobileEnv = {
  ...process.env,
  MOBILE_HOST_ENABLED: '1',
  MOBILE_HOST_BIND_LAN: '1',
  MOBILE_HOST_PORT: String(mobilePort),
  MOBILE_HOST_CREDENTIAL: credential,
  MOBILE_HOST_ALLOWED_ORIGINS: origins.join(','),
  MOBILE_PLAY_LAN_IPV4: lan ?? '',
  MOBILE_GAME_DEV_PORT: String(gamePort),
};

const mobile = spawn(
  process.execPath,
  ['--import', 'tsx', path.join(root, 'server/mobile/cli.ts'), '--enabled', '--lan'],
  { cwd: root, env: mobileEnv, stdio: ['ignore', 'pipe', 'pipe'] }
);

const viteEnv = {
  ...process.env,
  LOA_MOBILE_PORT: String(mobilePort),
};

let mobileReady = false;
mobile.stderr.on('data', (d) => process.stderr.write(d));
mobile.stdout.on('data', (d) => {
  process.stdout.write(d);
  if (String(d).includes('listening')) mobileReady = true;
});

try {
  await waitForHealth(mobilePort);
} catch (err) {
  console.error('[play] Mobile host failed to start:', err.message);
  mobile.kill('SIGTERM');
  process.exit(1);
}

const vite = spawn('npm', ['run', 'dev', '--', '--port', String(gamePort), '--strictPort'], {
  cwd: root,
  env: viteEnv,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

console.log('\n[play] Game:      http://localhost:' + gamePort + '/');
console.log('[play] Mobile UI: http://127.0.0.1:' + mobilePort + '/mobile/');
if (lan) console.log('[play] Mobile LAN: http://' + lan + ':' + mobilePort + '/mobile/');
if (candidates.length > 1) console.log('[play] LAN candidates: ' + candidates.join(', '));
console.log('[play] Configure controllers: Settings > Controllers (bootstrap is automatic in dev).\n');

function shutdown() {
  vite.kill('SIGTERM');
  mobile.kill('SIGTERM');
  setTimeout(() => {
    vite.kill('SIGKILL');
    mobile.kill('SIGKILL');
    process.exit(0);
  }, 2000);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (process.platform === 'win32') {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl.on('SIGINT', shutdown);
}