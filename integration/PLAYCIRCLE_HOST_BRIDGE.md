# PlayCircle Host Bridge Contract (`playcircle-bridge` v1.0.0)

`src/game/hostBridge.ts` implements a strict, origin-validated, fail-closed `postMessage` protocol between PlayCircle 8-Ball Pool inside PlayCircle's `HTML5_SANDBOX` iframe and the parent PlayCircle host window.

## Security Guarantees

- **Strict origin allowlist**: Messages from `null`, `*`, or origins not matching the explicit allowlist (derived from `document.referrer` / `window.location.origin` or injected config) are dropped.
- **Source verification**: When embedded, `event.source === window.parent` is enforced.
- **Schema & size validation**: Only plain JSON objects matching `protocol: "playcircle-bridge"`, `gameId: "playcircle-8ball-pool"`, finite numeric `timestamp`, and serialized size `<= 16 KB` are accepted.
- **Zero arbitrary commands**: Only allowlisted inbound message types are processed.
- **Fail-closed identity**: Player identity is marked `authenticated` ONLY when the host explicitly sets `verifiedByHost: true`. Avatar URLs are restricted to `https:`.
- **No wildcard replies**: Outbound messages never use `"*"` as targetOrigin.

## Envelope Format

```json
{
  "protocol": "playcircle-bridge",
  "version": "1.0.0",
  "gameId": "playcircle-8ball-pool",
  "type": "GAME_READY",
  "timestamp": 1766959200000,
  "payload": {}
}
```

## Inbound Messages (Host → Game)

| Type | Payload | Effect |
|---|---|---|
| `HOST_INIT_ACK` | `{ hostVersion, authState, player?, locale?, allowedCapabilities?, serverTimeMs? }` | Marks bridge connected, syncs clock offset & verified player identity |
| `HOST_PAUSE` | `{}` | Pauses match and turn timer |
| `HOST_RESUME` | `{}` | Resumes match and turn timer |
| `HOST_AUTH_UPDATED` | `{ authState, player? }` | Updates auth state; revokes identity if unverified |
| `HOST_SESSION_REVOKED` | `{}` | Clears identity and returns safely to main lobby |
| `HOST_ERROR` | `{ code, message }` | Logs structured host error |

## Outbound Messages (Game → Host)

| Type | Payload | Purpose |
|---|---|---|
| `GAME_READY` | `{ gameId, gameVersion, bridgeVersion, minHostBridgeVersion, capabilities }` | Sent on iframe boot when embedded |
| `GAME_ERROR` | `{ code, message }` | Reports fatal client errors (e.g. `WEBGL_UNAVAILABLE`) |
| `GAME_MATCH_EVENT` | `{ matchId, mode, winnerSide, reason, sequence, clientAttested: false }` | Informational match outcome event (server remains authoritative) |
| `GAME_EXIT_REQUEST` | `{ gameId, reason }` | Requests host exit back to PlayCircle shell |

## Standalone Mode

When opened outside an iframe (or when no host responds), the bridge remains in `standalone` mode (`connected: false`) and the game runs normally with AI and Local 2-Player modes.
