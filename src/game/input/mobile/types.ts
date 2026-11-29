/** Wire shapes aligned with server/mobile protocol (legends_arena_mobile_v1). */

export type PlayerSlot = 1 | 2;

export interface MobileHeldWire {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  block: boolean;
  special3Held: boolean;
}

export interface MobileEdgesWire {
  punchPressed: boolean;
  kickPressed: boolean;
  grabPressed: boolean;
  special1Pressed: boolean;
  special2Pressed: boolean;
  special3Pressed: boolean;
  special4Pressed: boolean;
  pausePressed: boolean;
  /** Menu navigation (legends_arena_mobile_v1 extension; optional on wire). */
  confirmPressed: boolean;
  backPressed: boolean;
  selectPressed: boolean;
  startPressed: boolean;
  openMenuPressed: boolean;
}

export const EMPTY_MOBILE_HELD: MobileHeldWire = {
  left: false,
  right: false,
  up: false,
  down: false,
  block: false,
  special3Held: false,
};

export const EMPTY_MOBILE_EDGES: MobileEdgesWire = {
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

export interface InputRelayPayload {
  remoteSessionId: string;
  slot: PlayerSlot;
  assignmentGeneration: number;
  seq: number;
  held: MobileHeldWire;
  edges: MobileEdgesWire;
}

export type MobileHostConnectionPhase =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'authenticated'
  | 'error';

export interface MobileControllerPublicState {
  remoteSessionId: string;
  deviceLabel: string;
  pendingId: string | null;
  paired: boolean;
  slot: PlayerSlot | null;
  assignmentGeneration: number;
  suspended: boolean;
  transportConnected: boolean;
  recoveryReservedUntilMs: number | null;
}

export interface MobileHostPublicState {
  phase: MobileHostConnectionPhase;
  wsUrl: string;
  httpMobileUrl: string;
  pairCode: string | null;
  pairExpiresAt: number | null;
  pairAuthorizedSlot: PlayerSlot | null;
  authorizationId: string | null;
  pendingRequests: {
    pendingId: string;
    deviceLabel: string;
    pairCode: string;
    expiresAtMs: number | null;
  }[];
  controllers: MobileControllerPublicState[];
  lastError: string | null;
}