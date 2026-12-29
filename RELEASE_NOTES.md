# Release Notes — PlayCircle 8-Ball Pool v1.3.0

## Summary

Release `1.3.0` packages PlayCircle 8-Ball Pool as a **flat, self-contained, zero-external-network** `HTML5_SANDBOX` archive (`release/playcircle-8ball-pool-v1.3.0.zip`) compatible with PlayCircle's release pipeline and standalone browser execution.

## Packaging & Security Hardening (Latest Update)

- **Removed nested archive from repo root**: Deleted `playcircle-8ball-pool-v1.3.0.zip` and gitignored `*.zip` and `release/`.
- **Flat release builder (`scripts/build-release-package.mjs`)**: Generates flat root layout (`index.html`, `assets/`, `LICENSE`, `THIRD_PARTY_NOTICES.txt`, `manifest.json`, `inventory.json`, `SHA256SUMS.txt`) and excludes `assets/aistudio/` screenshots and duplicate `src/assets/` copies.
- **Fail-closed package validator (`scripts/validate-game-package.mjs`)**: Validates archive safety, flat root, manifest schema, relative assets, inventory/checksum hashes, and static security rules without extracting untrusted files.
- **Host bridge hardening (`src/game/hostBridge.ts`)**: Enforces exact `gameId` match (rejects `*`) and removes implicit `document.referrer` origin trust in favor of `window.location.origin` and `<meta name="playcircle-host-origins">`.
- **Production debug global stripped (`src/game/PoolScene3D.ts`)**: `window.__POOL_DEBUG__` registration and cleanup are now strictly `import.meta.env.DEV`.
- **Zero external font CDN calls (`index.html`)**: Removed Google Fonts `<link>` tags so the package runs with `allowedDomains: []` and offline system font fallbacks.

## Core v1.3.0 Game Features

- **4 Camera Modes**: `Standard`, `Precision`, `Overhead`, and `Follow`.
- **PlayCircle Host Bridge (`playcircle-bridge` v1.0.0)** & fail-closed **Multiplayer Adapter** (`SERVER_UNAVAILABLE` until live backend is connected).
- **60s Shot Timer Refresh Resistance**, procedural Web Audio lounge ambience, haptic feedback, reduced-motion mode, WebGL availability fallback, and recursive GPU resource disposal.

## Rollback

- Previous version: `1.2.0`
- Safe to rollback: `true`
