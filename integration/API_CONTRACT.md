# PlayCircle Backend API Contract (Required for Live Online Multiplayer)

PlayCircle 8-Ball Pool does **not** invent endpoints, hardcode credentials, or fake remote players. To enable live online multiplayer, connect an implementation of `MultiplayerAdapter` (`src/game/multiplayerAdapter.ts`) backed by authenticated PlayCircle server APIs and authoritative game physics.

## Required Adapter Methods

| Method | Purpose | Server Requirement |
|---|---|---|
| `enqueueRandomMatch(playerId)` | Enqueue verified player into 1v1 matchmaking | Enforce auth, rate limits, duplicate-queue lock, timeout cleanup |
| `cancelQueue(ticketId)` | Cancel pending queue entry | Validate ticket ownership |
| `createPrivateRoom(hostPlayerId, hostName)` | Create room with unique 6-char code (`^[A-HJ-NP-Z2-9]{6}$`) | Set TTL expiry, persist host ownership |
| `joinPrivateRoom(roomCode, playerId, playerName)` | Join existing room by code | Validate room exists, unexpired, capacity & permissions |
| `leavePrivateRoom(roomCode, playerId)` | Leave room / promote or close | Broadcast presence update & cleanup empty rooms |
| `submitShot(matchId, command)` | Submit `{ commandId, sequence, playerIndex, angle, power, spin, timestamp }` | Authoritative turn check, idempotent `commandId`, monotonic `sequence`, server-side 60s timer check, server-side 240Hz physics execution |
| `disconnect()` | Tear down sockets & listeners cleanly | Support reconnect within grace window |

## Reference Database Blueprint

See `src/game/dbSchemaReference.ts` for the reference SQL table blueprint (`pool_game_configs`, `pool_matches`, `pool_shot_commands`, `pool_player_statistics`, `pool_ai_statistics`, `pool_match_audit_logs`) with RLS enabled. AI statistics remain strictly isolated from human ratings and monetized revenue splits (`20% / 5% / 75%`).

## Current Build Status

- `UnconfiguredMultiplayerAdapter` is active by default and fails closed with `SERVER_UNAVAILABLE`.
- No fake humans, fake online wins, or fake coin payouts are generated.
- **Required external dependencies to go live**: Authenticated PlayCircle backend API + WebSocket game server running deterministic physics + database credentials (stored server-side only).
