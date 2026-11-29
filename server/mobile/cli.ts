import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileHostServer } from './server';
import { resolveConfigFromEnv } from './configuration';

const staticRoot = join(dirname(fileURLToPath(import.meta.url)), 'static');

const args = process.argv.slice(2);
const enabled = args.includes('--enabled') || args.includes('-e');
const lan = args.includes('--lan');

const config = resolveConfigFromEnv({
  enabled: enabled || undefined,
  bindAddress: lan ? '0.0.0.0' : undefined,
  staticRoot,
});

const server = new MobileHostServer(config);

if (!config.enabled) {
  console.error(
    'Mobile host is disabled by default (DEC-MOB-06). Start with --enabled or MOBILE_HOST_ENABLED=1'
  );
  process.exit(1);
}

server
  .start()
  .then(({ port }) => {
    console.log(`Mobile host listening on ${config.bindAddress}:${port}`);
    console.log(`Protocol: legends_arena_mobile_v1`);
    console.log(`Health: http://${config.bindAddress === '0.0.0.0' ? '127.0.0.1' : config.bindAddress}:${port}/health`);
    console.log(`WebSocket: ws://${config.bindAddress === '0.0.0.0' ? '<LAN-IP>' : config.bindAddress}:${port}/ws`);
    console.log(`Mobile UI: http://${config.bindAddress === '0.0.0.0' ? '127.0.0.1' : config.bindAddress}:${port}/mobile/`);
    if (config.bindAddress === '0.0.0.0') {
      console.warn('LAN mode: traffic is plaintext ws://. Set MOBILE_HOST_ALLOWED_ORIGINS for browser clients.');
    }
    if (process.env.MOBILE_HOST_CREDENTIAL?.length) {
      console.log('Host credential: supplied via MOBILE_HOST_CREDENTIAL (not printed).');
    } else {
      console.log('Host credential: generated at runtime — set MOBILE_HOST_CREDENTIAL and pass to the game host securely.');
    }
  })
  .catch((err: NodeJS.ErrnoException) => {
    console.error(err.message);
    process.exit(1);
  });

function shutdown(): void {
  server.stop().then(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);