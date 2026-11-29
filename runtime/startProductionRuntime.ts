import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { MobileHostServer } from '../server/mobile/server';
import { resolveConfigFromEnv } from '../server/mobile/configuration';
import { pickPrimaryLanIPv4, listEligibleIPv4 } from '../server/mobile/networkDetect';
import { createGameHttpServer, listenGameHttpServer } from './gameHttpServer';

export interface ProductionRuntimeOptions {
  readonly runtimeRoot: string;
  readonly gamePort?: number;
  readonly mobilePort?: number;
  readonly mobileEnabled?: boolean;
  readonly mobileLan?: boolean;
  readonly openBrowser?: boolean;
  readonly instanceId?: string;
}

export interface ProductionRuntimeHandle {
  readonly instanceId: string;
  readonly gamePort: number;
  readonly mobilePort: number | null;
  readonly gameUrl: string;
  stop(): Promise<void>;
}

export function resolveRuntimeRoot(fromModuleUrl: string): string {
  return resolve(dirname(fileURLToPath(fromModuleUrl)));
}

export async function startProductionRuntime(options: ProductionRuntimeOptions): Promise<ProductionRuntimeHandle> {
  const runtimeRoot = resolve(options.runtimeRoot);
  const distRoot = join(runtimeRoot, 'dist');
  const staticRoot = join(runtimeRoot, 'mobile-static');
  const gamePort =
    options.gamePort !== undefined
      ? options.gamePort
      : process.env.LOA_GAME_PORT !== undefined
        ? Number(process.env.LOA_GAME_PORT)
        : 3000;
  const mobilePort =
    options.mobilePort !== undefined
      ? options.mobilePort
      : process.env.LOA_MOBILE_PORT !== undefined
        ? Number(process.env.LOA_MOBILE_PORT)
        : 3001;
  const mobileEnabled =
    options.mobileEnabled ??
    (process.env.LOA_MOBILE_ENABLED === '1' || process.env.LOA_MOBILE_ENABLED === 'true');

  const instanceId = options.instanceId ?? randomBytes(8).toString('hex');
  const envCred = process.env.MOBILE_HOST_CREDENTIAL;
  const credential =
    envCred && envCred.length > 0 ? envCred : randomBytes(32).toString('base64url');

  process.env.MOBILE_HOST_CREDENTIAL = credential;

  let mobileServer: MobileHostServer | null = null;
  let boundMobile: number | null = null;

  if (mobileEnabled) {
    const lan = options.mobileLan ?? process.env.LOA_MOBILE_LAN === '1';
    const primaryLan = lan ? pickPrimaryLanIPv4(listEligibleIPv4()) : null;
    const origins = [
      `http://127.0.0.1:${gamePort}`,
      `http://localhost:${gamePort}`,
      `http://127.0.0.1:${mobilePort}`,
      `http://localhost:${mobilePort}`,
    ];
    if (primaryLan) {
      origins.push(`http://${primaryLan}:${gamePort}`, `http://${primaryLan}:${mobilePort}`);
    }

    const config = resolveConfigFromEnv({
      enabled: true,
      port: mobilePort,
      bindAddress: lan ? '0.0.0.0' : '127.0.0.1',
      hostCredential: credential,
      staticRoot,
      allowedOrigins: origins,
      playLanIPv4: primaryLan,
      gameDevPort: gamePort,
    });
    mobileServer = new MobileHostServer(config);
    const started = await mobileServer.start();
    boundMobile = started.port;
  }

  const gameHttp = createGameHttpServer({
    distRoot,
    port: gamePort,
    mobileLoopbackPort: boundMobile,
    instanceId,
  });
  const boundGame = await listenGameHttpServer(gameHttp, '127.0.0.1', gamePort);

  const pidFile = join(runtimeRoot, '.loa-runtime.pid');
  try {
    mkdirSync(runtimeRoot, { recursive: true });
    writeFileSync(pidFile, String(process.pid), 'utf8');
  } catch {
    /* optional */
  }

  const gameUrl = `http://127.0.0.1:${boundGame}/`;

  return {
    instanceId,
    gamePort: boundGame,
    mobilePort: boundMobile,
    gameUrl,
    async stop() {
      await gameHttp.stop();
      if (mobileServer) await mobileServer.stop();
    },
  };
}