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
      "pausePressed": false
    }
  }
}
```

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