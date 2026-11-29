# legends_arena_mobile_v1 (wire protocol v1)

## Envelope

```json
{
  "v": 1,
  "type": "message.type",
  "id": "uuid",
  "payload": {}
}
```

## assignmentGeneration (FIX-06)

Server-owned monotonic counter per `remoteSessionId`.

- Issued on **`assign.slot`** (initial assignment and recovery); repeated assign to the **same active slot** is idempotent (same generation).
- Included in **`assign.confirmed`**, **`input.frame`** (required), **`input.relay`**, **`input.suspended`**, **`input.neutral`**, **`assign.revoked`**, and **`session.close`** when applicable.
- Bumping generation clears held/edges and requires a **neutral** first `input.frame` (seq ≥ 0, no edges) to rearm.
- Frames with a mismatched generation → `GEN_MISMATCH`.
- After input timeout, suspended state requires neutral rearm; application `heartbeat.ping` does **not** renew input deadline.

## Session recovery (R06C)

Server issues a **recovery credential** (CSPRNG, independent of pair code) on each `assign.confirmed` to the **controller only** (`recoveryCredential` in payload). The server stores a SHA-256 digest only.

When the controller transport drops while a slot is assigned, the server:

- Neutralizes held/edges and keeps the slot reserved for `sessionRecoveryReserveMs` (default 120s, fixed at first loss).
- Notifies the host with `session.recovery.pending` (not `session.close`).
- Notifies the host on success with `session.recovery.resumed`, or `session.expired` when the reserve ends.

Controller recovery (new WebSocket, role `none`):

```json
{ "type": "session.recover.request", "payload": { "remoteSessionId": "…", "recoveryCredential": "…" } }
```

Success: `session.recover.accepted` then `assign.confirmed` with a **new** `assignmentGeneration` and **rotated** `recoveryCredential`. Neutral rearm is required before gameplay frames.

Failure: `session.recover.rejected` with `errorCode` `RECOVERY_EXPIRED` or `RECOVERY_INVALID`.

The browser may persist `{ remoteSessionId, recoveryCredential, slot, origin }` in **sessionStorage** for tab reloads only (never in URL/query/logs/diagnostics).

## input.frame example

```json
{
  "v": 1,
  "type": "input.frame",
  "id": "a1b2c3d4-…",
  "payload": {
    "assignmentGeneration": 2,
    "seq": 3,
    "held": {
      "left": false,
      "right": true,
      "up": false,
      "down": false,
      "block": false,
      "special3Held": false
    },
    "edges": {
      "punchPressed": true,
      "kickPressed": false,
      "grabPressed": false,
      "special1Pressed": false,
      "special2Pressed": false,
      "special3Pressed": false,
      "special4Pressed": false,
      "pausePressed": false,
      "confirmPressed": false,
      "backPressed": false,
      "selectPressed": false,
      "startPressed": false,
      "openMenuPressed": false
    }
  }
}
```

### Menu navigation edges (v1 extension, GAME-FEAT-02C-R06D)

Optional boolean fields on `edges` (default `false` when omitted on the wire):

| Field | Role |
| --- | --- |
| `confirmPressed` | Confirm focused menu option (also: `punchPressed` on host when not in combat) |
| `backPressed` | Back / cancel (`kickPressed` maps on host in menus) |
| `selectPressed` | Alternate confirm |
| `startPressed` | Contextual advance / pause-toggle (**gamepads**; optional on wire). Current mobile **page UI** emits MENU + SELECT only — no center START button. |
| `openMenuPressed` | Open pause menu or return toward main menu contextually |

**Compatibility:** `v=1` servers accept frames without these keys (parsed as `false`). Controllers that omit START/MENU/SELECT must be updated to the current mobile page to use menu navigation; combat-only frames remain valid.

## assign.confirmed example

```json
{
  "v": 1,
  "type": "assign.confirmed",
  "id": "…",
  "payload": {
    "slot": 1,
    "assignmentGeneration": 2
  }
}
```

## input.relay example

```json
{
  "v": 1,
  "type": "input.relay",
  "id": "…",
  "payload": {
    "remoteSessionId": "…",
    "slot": 1,
    "assignmentGeneration": 2,
    "seq": 3,
    "held": { "right": true },
    "edges": { "punchPressed": true }
  }
}
```

## WebSocket upgrade (FIX-04)

- Path must be exactly `/ws`.
- LAN bind (`0.0.0.0`): if `MOBILE_HOST_ALLOWED_ORIGINS` is set, reject upgrades whose `Origin` header is present and not listed.
- Connections **without** `Origin` (typical Node `ws` clients) remain allowed for host tooling and automated tests.

## Limits

- `maxPayload`: 4096 bytes on `WebSocketServer` plus handler validation.
- Input idle timeout: default 500 ms from assignment (or last accepted frame), independent of transport heartbeat.