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
  confirmPressed: false,
  backPressed: false,
  selectPressed: false,
  startPressed: false,
  openMenuPressed: false,
};

type MessageWaiter = {
  resolve: (env: WireEnvelope) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const inboundBuffer = new WeakMap<WebSocket, WireEnvelope[]>();
const inboundWaiters = new WeakMap<WebSocket, MessageWaiter[]>();

/** Buffers inbound frames so back-to-back server messages are not lost between awaits. */
function ensureInboundBuffer(ws: WebSocket): void {
  if (inboundBuffer.has(ws)) return;
  inboundBuffer.set(ws, []);
  inboundWaiters.set(ws, []);
  ws.on('message', (data) => {
    const env = JSON.parse(String(data)) as WireEnvelope;
    const buf = inboundBuffer.get(ws)!;
    const waiters = inboundWaiters.get(ws)!;
    if (waiters.length > 0) {
      const w = waiters.shift()!;
      clearTimeout(w.timer);
      w.resolve(env);
    } else {
      buf.push(env);
    }
  });
}

export function waitOpen(ws: WebSocket): Promise<void> {
  ensureInboundBuffer(ws);
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    ws.on('open', () => resolve());
    ws.on('error', reject);
  });
}

export function waitMessage(ws: WebSocket, timeoutMs = 3000): Promise<WireEnvelope> {
  ensureInboundBuffer(ws);
  const buf = inboundBuffer.get(ws)!;
  if (buf.length > 0) {
    return Promise.resolve(buf.shift()!);
  }
  return new Promise((resolve, reject) => {
    const entry: MessageWaiter = {
      resolve,
      reject,
      timer: setTimeout(() => {
        const waiters = inboundWaiters.get(ws)!;
        const idx = waiters.indexOf(entry);
        if (idx >= 0) waiters.splice(idx, 1);
        reject(new Error('timeout'));
      }, timeoutMs),
    };
    inboundWaiters.get(ws)!.push(entry);
  });
}

export async function autoPair(
  host: WebSocket,
  wsUrl: string,
  authorizedSlot: 1 | 2,
  deviceLabel = 'phone'
): Promise<{
  ctrl: WebSocket;
  remoteSessionId: string;
  assignmentGeneration: number;
  recoveryCredential: string | null;
}> {
  sendEnvelope(host, 'host.pair.code.issue', { authorizedSlot });
  const issued = await waitMessage(host);
  const code = String(issued.payload.pairCode);
  const ctrl = new WebSocket(wsUrl);
  await waitOpen(ctrl);
  sendEnvelope(ctrl, 'pair.request', { pairCode: code, deviceLabel });
  const accepted = await waitMessage(ctrl);
  if (accepted.type !== 'pair.accepted') {
    throw new Error(`expected pair.accepted got ${accepted.type}`);
  }
  const assign = await waitMessage(ctrl);
  if (assign.type !== 'assign.confirmed') {
    throw new Error(`expected assign.confirmed got ${assign.type}`);
  }
  const onHost = await waitMessage(host);
  if (onHost.type !== 'pair.auto_assigned') {
    throw new Error(`expected pair.auto_assigned got ${onHost.type}`);
  }
  return {
    ctrl,
    remoteSessionId: String(accepted.payload.remoteSessionId),
    assignmentGeneration: Number(assign.payload.assignmentGeneration),
    recoveryCredential:
      typeof assign.payload.recoveryCredential === 'string' ? assign.payload.recoveryCredential : null,
  };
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

/** Neutral-first-frame after auto-pair (slot already assigned on the server). */
export async function neutralRearm(
  host: WebSocket,
  ctrl: WebSocket,
  assignmentGeneration: number,
  seq = 0
): Promise<void> {
  sendEnvelope(ctrl, 'input.frame', {
    seq,
    assignmentGeneration,
    held: NEUTRAL_HELD,
    edges: NEUTRAL_EDGES,
  });
  for (;;) {
    const msg = await waitMessage(host);
    if (msg.type === 'input.relay') return;
    if (msg.type === 'assign.confirmed') continue;
    throw new Error(`expected input.relay after neutral rearm got ${msg.type}`);
  }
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
  await neutralRearm(host, ctrl, generation);
  return generation;
}

function assertAssignConfirmed(msg: WireEnvelope): void {
  if (msg.type !== 'assign.confirmed') {
    throw new Error(`expected assign.confirmed got ${msg.type}`);
  }
}