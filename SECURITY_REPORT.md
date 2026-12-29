# Security Report — PlayCircle 8-Ball Pool v1.3.0

## Root Causes Repaired in This Repository

1. **Nested Archive Removed**: Deleted the committed/exported root archive `playcircle-8ball-pool-v1.3.0.zip` and added `*.zip` and `release/` to `.gitignore` so future GitHub exports never contain nested archives.
2. **Flat Sandbox Packaging & Integrity**: Replaced the non-flat `dist/`-wrapped ZIP with `scripts/build-release-package.mjs`, which emits a flat `release/playcircle-8ball-pool-v1.3.0.zip` containing root `index.html`, `assets/` (excluding `assets/aistudio/` screenshots), `LICENSE`, `THIRD_PARTY_NOTICES.txt`, `manifest.json`, `inventory.json`, and `SHA256SUMS.txt`.
3. **Host Bridge Hardening (`src/game/hostBridge.ts`)**:
   - Rejected wildcard `gameId: '*'` in `parseHostEnvelope()` (exact `playcircle-8ball-pool` required).
   - Removed implicit `document.referrer` trust in `createDefaultAllowedOrigins()` — now trusts only `window.location.origin` and explicit origins declared via `<meta name="playcircle-host-origins" content="...">`.
   - Enforces origin allowlisting, `event.source === window.parent`, `16 KB` payload bound, fail-closed `verifiedByHost === true`, and `https:` avatar URLs.
4. **Production Debug & Dev-Runtime Stripping (`src/game/PoolScene3D.ts`, `scripts/build-release-package.mjs`)**: Gated both registration and cleanup of `window.__POOL_DEBUG__` behind `import.meta.env.DEV` (without optional chaining) and forced `NODE_ENV=production` with `--mode production` during release builds, completely stripping `__POOL_DEBUG__`, `jsxDEV`, and local `/app/applet/` build paths.
5. **Zero External Runtime Network Calls (`index.html`)**: Removed external Google Fonts `<link>` tags so the game runs cleanly with `allowedDomains: []` under strict HTML5 sandbox CSP.
6. **Fail-Closed Package Validator (`scripts/validate-game-package.mjs`)**: Rejects corrupt/encrypted entries, nested archives, path traversal, symlinks, duplicate normalized paths, forbidden repo files/extensions, zip-bomb ratios, broken relative assets, invalid manifests/permissions/domains, tampered SHA-256 checksums, hardcoded secret patterns, `eval()`, `new Function()`, `document.write()`, wildcard `postMessage(..., '*')`, `__POOL_DEBUG__`, `jsxDEV`, and `/app/applet/` path leaks.

## Automated Static Findings & Review Notes

- **Package Validator (`npm run validate:package`)**: `PASS` (0 blocking findings, 0 warnings).
- **Hardcoded Secrets / Unsafe Sinks**: None found in packaged runtime files.
- **Unused Dependencies in Repo `package.json`**: `@google/genai`, `dotenv`, `express` are declared in `package.json` but not imported or bundled in client runtime code. `bun.lock` was intentionally preserved.
- **Reference SQL DDL File (`src/game/dbSchemaReference.ts`)**: Contains an embedded SQL blueprint string (`SUPABASE_MIGRATION_BLUEPRINT`) and preview references imported by `LobbyModal.tsx`. Retained to preserve existing working UI; inspect during external AI/manual review in case the PlayCircle AI reviewer flagged it.

## External Verification Status (Not Available in This Workspace)

- **Exact 3 PlayCircle AI Review Findings**: `BLOCKED` (quarantined PlayCircle AI review log is not present in this repository).
- **10 External Security Scanners** (`clamscan`, `yara`, `trivy`, `osv-scanner`, `scancode`, `syft`, `grype`, `gitleaks`, `semgrep`, `nomos`): `BLOCKED` (binaries not installed in this container).
- **Isolated QA Sandbox (Chromium/Playwright) & Worker Attestation**: `BLOCKED` (workers, Docker, Chromium, and Playwright are not configured here).
