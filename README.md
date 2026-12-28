# PlayCircle 8-Ball Pool (v1.3.0)

Production-buildable 3D American 8-Ball Pool game built with **React 19**, **TypeScript**, **Tailwind CSS v4**, and **Three.js**, packaged for PlayCircle Super Admin's isolated `HTML5_SANDBOX` runtime while remaining fully runnable standalone in any modern browser.

## Key Features

- **3D Billiard Hall & Table**: Accurate 9-foot tournament proportions, woven worsted baize, K-66 rubber cushions, inlaid brass diamond sights, 16 glossy phenolic balls with quaternion rolling, composite wooden cue stick, procedural PBR textures, `RoomEnvironment` reflections, and 4 graphics quality tiers (`low`, `medium`, `high`, `ultra`) with software-WebGL protection.
- **4 Camera Modes**: `Standard` (3D), `Precision` (close aiming), `Overhead` (top-down), and `Follow` (ball-follow tracking) with smooth exponential damping and responsive landscape/portrait framing.
- **Aiming & Controls**: Direct drag aiming, vertical right-side gold fine-aim dial, vertical power meter, spin/English control pad, optional guideline/trajectory/bank-shot toggles, keyboard shortcuts (`Space`, `C`, `M`, `Esc`, `ArrowUp`/`ArrowDown`), and optional haptic feedback.
- **Deterministic 240Hz Physics & Rules Engine**: Standard American 8-Ball rules covering break shots, open table, solids/stripes assignment, legal/illegal first contact, scratch, ball-in-hand, kitchen restrictions, no-rail fouls, combination shots, and legal/illegal 8-ball outcomes.
- **60-Second Shot Timer**: Idempotent timeout handling, pause/resume support, browser-refresh deadline persistence, and server-offset clock hook for authoritative online sync.
- **5 AI Difficulties**: `Beginner`, `Easy`, `Medium`, `Hard`, and `Expert` with distinct aim error, power error, spin, bank-shot, safety, and cue-positioning logic.
- **Audio & Accessibility**: Procedural Web Audio SFX (cue strikes, ball clacks, cushion thumps, pocket drops, foul/win/defeat stings), optional synthesized lounge music ambience, master volume slider, haptic feedback toggle, reduced motion toggle, EN/HI localization, and color-independent numbered balls.
- **PlayCircle Host Bridge**: Origin-validated, fail-closed `postMessage` adapter (`playcircle-bridge` v1.0.0) with standalone browser fallback.
- **WebGL Safety**: Graceful unsupported-device fallback UI and full GPU geometry/material/texture cleanup on unmount.

## Development & Build

```bash
npm install
npm run lint          # TypeScript check (tsc --noEmit)
node --import tsx --test src/game/*.test.ts
npm run build         # Outputs relative-asset production bundle in dist/
```

## External Backend Status

Local **AI** (5 levels) and **Local 2-Player (Pass & Play)** modes are fully working offline. **Online Random Matchmaking** and **Remote Friends Private Rooms** fail closed with honest `SERVER_UNAVAILABLE` status until connected to a live PlayCircle backend server (see `integration/API_CONTRACT.md`).
