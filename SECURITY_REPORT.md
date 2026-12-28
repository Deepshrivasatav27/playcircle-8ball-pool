# Security Report — PlayCircle 8-Ball Pool v1.3.0

## Automated Static Checks Performed

- Scanned `src/` and `index.html` for unsafe DOM/code sinks (`eval`, `new Function`, `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`), hardcoded secrets (`AIza...`, `sk-...`, `ghp_...`), and wildcard `postMessage(..., '*')`.
- Result: **CLEAN** (0 matches found).

## Safeguards Implemented

1. **Origin-Validated Host Bridge**: `PlayCircleHostBridge` rejects `null`, `*`, and non-allowlisted origins, verifies `event.source === window.parent` when embedded, bounds envelope size to `16 KB`, and strictly allowlists inbound message types.
2. **Fail-Closed Identity**: Client never trusts arbitrary player IDs or unverified host claims; `verifiedByHost === true` is required for `authenticated` state. Dynamic avatar URLs are restricted to `https:`.
3. **Multiplayer Replay & Rate-Limit Guards**: `ActionRateLimiter` enforces sliding-window limits; `ShotReplayGuard` blocks duplicate `commandId` values and non-monotonic sequences; `isValidRoomCode` enforces unambiguous 6-char room codes.
4. **No Hardcoded Secrets**: Zero API keys, service-role keys, tokens, or `.env` files are bundled in the release package.
5. **No Unsafe Sandbox Overrides**: Game runs cleanly inside an isolated iframe with relative asset URLs (`./`) and never mutates parent window globals.
6. **Honest Rewards & Stats Isolation**: AI practice and local preview matches never modify real-player ratings or fabricate coin payouts.

## Remaining Production Backend Controls (External)

When connecting a live PlayCircle backend, server-side JWT/session verification, RLS policies, WebSocket rate limits, authoritative physics validation, and authoritative 60s shot timer enforcement must be deployed on the server.
