# PlayCircle 8-Ball Pool (v1.3.0)

Production-buildable 3D American 8-Ball Pool game built with **React 19**, **TypeScript**, **Tailwind CSS v4**, and **Three.js**, packaged as a flat, self-contained `HTML5_SANDBOX` archive for PlayCircle Super Admin while remaining fully runnable standalone in any modern browser.

## Key Features

- **3D Billiard Hall & Table**: Tournament proportions, woven worsted baize, K-66 cushions, brass diamond sights, 16 phenolic balls with quaternion rolling, composite wooden cue stick, procedural PBR textures, and 4 graphics quality tiers (`low`, `medium`, `high`, `ultra`).
- **4 Camera Modes**: `Standard` (3D), `Precision` (close aiming), `Overhead` (top-down), and `Follow` (ball-follow tracking) with responsive landscape/portrait framing.
- **Aiming & Controls**: Direct drag aiming, fine-aim dial, vertical power meter, spin/English control pad, optional trajectory/bank-shot guides, keyboard shortcuts, and haptic feedback.
- **Deterministic 240Hz Physics & Rules Engine**: Full American 8-Ball rules, 60-second shot timer with refresh-resistant deadlines, and 5 AI difficulties (`Beginner` to `Expert`).
- **Audio, Accessibility & Localization**: Procedural Web Audio SFX, optional synthesized lounge ambience, master volume slider, reduced-motion mode, and EN/HI localization.
- **PlayCircle Host Bridge (`playcircle-bridge` v1.0.0)**: Origin-validated, fail-closed `postMessage` adapter requiring exact `gameId` match and explicit allowlisted origins (`window.location.origin` or `<meta name="playcircle-host-origins">`).
- **Offline / Zero External CDN Runtime**: Zero external font, script, audio, or model requests (`allowedDomains: []`).

## Development, Build & Release Packaging

```bash
npm install
npm run lint                                        # TypeScript check (tsc --noEmit)
node --import tsx --test src/game/*.test.ts         # Game unit tests (60 tests)
node --test scripts/validate-game-package.test.mjs  # Package validator security tests (11 tests)
npm run build:release                               # Builds flat release/playcircle-8ball-pool-v1.3.0.zip
npm run validate:package                            # Validates ZIP security, manifest, assets, checksums
```

### Release Package Layout (`release/playcircle-8ball-pool-v1.3.0.zip`)

Built strictly flat (never nested inside `dist/` or committed into the repo root):

- `index.html` (relative `./assets/...` references only)
- `assets/` (bundled JS, CSS, avatars, and backdrops; excludes `assets/aistudio/` screenshots)
- `manifest.json` (`HTML5_SANDBOX`, `entryPoint: "index.html"`, `permissions: []`, `allowedDomains: []`)
- `inventory.json` (byte sizes, MIME types, and SHA-256 digests)
- `SHA256SUMS.txt` (includes `inventory.json`)
- `LICENSE` and `THIRD_PARTY_NOTICES.txt`

> **Important:** Do not commit `.zip` files or `release/` into GitHub exports (both are ignored in `.gitignore`). Upload `release/playcircle-8ball-pool-v1.3.0.zip` directly in PlayCircle Super Admin or push the cleaned source repository without root archives.

## External Backend Status

Local **AI** (5 levels) and **Local 2-Player (Pass & Play)** modes work fully offline. **Online Matchmaking** and **Remote Friends Rooms** fail closed with `SERVER_UNAVAILABLE` until connected to a live PlayCircle backend server (see `integration/API_CONTRACT.md`).
