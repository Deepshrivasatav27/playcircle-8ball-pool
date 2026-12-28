# Release Notes — PlayCircle 8-Ball Pool v1.3.0

## Summary

Release `1.3.0` upgrades PlayCircle 8-Ball Pool for isolated `HTML5_SANDBOX` deployment via PlayCircle Super Admin's Game Upload Center.

## Changes in v1.3.0

- **4th Camera Mode (`Follow`)**: Added selectable Ball-Follow camera alongside `Standard`, `Precision`, and `Overhead`.
- **PlayCircle Host Bridge (`src/game/hostBridge.ts`)**: Added origin-validated, fail-closed `playcircle-bridge` v1.0.0 adapter with pause/resume, version/error reporting, match event notification, session revocation, and exit-to-PlayCircle action.
- **Multiplayer Adapter (`src/game/multiplayerAdapter.ts`)**: Added clean `MultiplayerAdapter` interface with room code validation, expiry checks, sliding-window rate limiter, replay/sequence guard, and fail-closed `UnconfiguredMultiplayerAdapter`.
- **60s Shot Timer Refresh Resistance**: Added `persistLocalTurnDeadline`, `restoreLocalTurnDeadline`, and `clearLocalTurnDeadline` helpers so refreshing cannot grant extra shot clock time.
- **Audio, Haptics & Accessibility**: Added master volume slider, optional procedural lounge music ambience (autoplay-safe), haptic feedback helper (`triggerHaptic`) wired to shots/fouls/endings, and reduced-motion toggle (`data-reduced-motion="true"` disables camera shake and UI animations).
- **WebGL Fallback & Resource Cleanup**: Added `isWebGLAvailable()` guard with user-friendly fallback UI and recursive scene-graph disposal of geometries, materials, and textures on unmount.
- **Sandbox Packaging**: Configured Vite `base: './'` for relative asset loading inside sandboxed paths and added `playcircle-game-manifest.json`, `LICENSE`, integration docs, security report, and test report.

## Rollback

- Previous version: `1.2.0`
- Safe to rollback: `true` (backward-compatible `localStorage` settings migration preserves existing preferences).
