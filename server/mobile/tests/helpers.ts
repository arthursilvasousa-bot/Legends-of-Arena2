import WebSocket from 'ws';
import type { WireEnvelope } from '../protocol';

export const NEUTRAL_HELD = {
  left: false,
  right: false,
  up: false,
  down: false,
  block: false,
  special3Held: false,
};

export const NEUTRAL_EDGES = {
  punchPressed: false,
  kickPressed: false,
  grabPressed: false,
  special1Pressed: false,
  special2Pressed: false,
  special3Pressed: false,
  special4Pressed: false,
  pausePressed: false,
};

export function waitOpen(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
}

export function waitMessage(ws: WebSocket, timeoutMs = 3000): Promise<WireEnvelope> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    ws.once('message', (data) => {
      clearTimeout(t);
      resolve(JSON.parse(String(data)) as WireEnvelope);
    });
  });
}

export function sendEnvelope(ws: WebSocket, type: string, payload: Record<string, unknown>, id?: string): void {
  ws.send(
    JSON.stringify({
      v: 1,
      type,
      id: id ?? crypto.randomUUID(),
      payload,
    })
  );
}

export async function assignAndRearm(
  host: WebSocket,
  ctrl: WebSocket,
  remoteSessionId: string,
  slot: 1 | 2
): Promise<number> {
  sendEnvelope(host, 'assign.slot', { remoteSessionId, slot });
  const onCtrl = await waitMessage(ctrl);
  assertAssignConfirmed(onCtrl);
  const generation = onCtrl.payload.assignmentGeneration as number;
  sendEnvelope(ctrl, 'input.frame', {
    seq: 0,
    assignmentGeneration: generation,
    held: NEUTRAL_HELD,
    edges: NEUTRAL_EDGES,
  });
  await waitMessage(host);
  return generation;
}

function assertAssignConfirmed(msg: WireEnvelope): void {
  if (msg.type !== 'assign.confirmed') {
    throw new Error(`expected assign.confirmed got ${msg.type}`);
  }
}