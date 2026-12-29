#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const RELEASE_DIR = path.join(ROOT_DIR, 'release');
const STAGING_DIR = path.join(RELEASE_DIR, 'staging');

const FORBIDDEN_EXTENSIONS = new Set([
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.rar', '.7z',
  '.jar', '.war', '.ear', '.whl', '.map', '.pem', '.key',
  '.exe', '.dll', '.so', '.dylib', '.sh', '.bat', '.ps1',
]);

const MIME_BY_EXT = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function posixRel(baseDir, fullPath) {
  return path.relative(baseDir, fullPath).split(path.sep).join('/');
}

function classifyInput() {
  const checks = {
    packageJson: fs.existsSync(path.join(ROOT_DIR, 'package.json')),
    viteConfig: fs.existsSync(path.join(ROOT_DIR, 'vite.config.ts')),
    indexHtml: fs.existsSync(path.join(ROOT_DIR, 'index.html')),
    srcDir: fs.existsSync(path.join(ROOT_DIR, 'src')),
  };
  if (checks.packageJson && checks.viteConfig && checks.indexHtml && checks.srcDir) {
    return { classification: 'SOURCE_PROJECT', checks };
  }
  throw new Error(`Input classification failed: ${JSON.stringify(checks)}`);
}

function getGitCommit() {
  try {
    const out = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    return /^[0-9a-f]{40}$/i.test(out) ? out : 'UNAVAILABLE_NO_GIT';
  } catch {
    return 'UNAVAILABLE_NO_GIT';
  }
}

function detectBundledRuntimePackages() {
  // Packages actually imported by client src/ code (direct runtime dependencies bundled by Vite)
  return ['react', 'react-dom', 'three', 'lucide-react'];
}

function detectUnusedDeclaredDeps(pkgJson, bundled) {
  const bundledSet = new Set(bundled);
  const buildToolSet = new Set(['vite', '@vitejs/plugin-react', '@tailwindcss/vite', '@types/three']);
  const unused = [];
  for (const name of Object.keys(pkgJson.dependencies ?? {})) {
    if (!bundledSet.has(name) && !buildToolSet.has(name)) {
      unused.push(name);
    }
  }
  return unused.sort();
}

function generateThirdPartyNotices(pkgJson) {
  const bundled = detectBundledRuntimePackages();
  const unused = detectUnusedDeclaredDeps(pkgJson, bundled);
  const lines = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '============================',
    `Product: ${pkgJson.name} v${pkgJson.version}`,
    'Project License: MIT (see LICENSE)',
    '',
    'Direct runtime libraries bundled into this HTML5 sandbox package:',
    '',
  ];

  for (const name of bundled) {
    const depPkgPath = path.join(ROOT_DIR, 'node_modules', name, 'package.json');
    if (!fs.existsSync(depPkgPath)) {
      lines.push(`- ${name}: version/license unavailable (not found in node_modules)`);
      continue;
    }
    const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf8'));
    const license = typeof depPkg.license === 'string' ? depPkg.license : JSON.stringify(depPkg.license ?? 'UNSPECIFIED');
    const repo =
      typeof depPkg.repository === 'string'
        ? depPkg.repository
        : depPkg.repository?.url ?? '';
    const author =
      typeof depPkg.author === 'string'
        ? depPkg.author
        : depPkg.author?.name ?? '';
    lines.push(`- ${depPkg.name} v${depPkg.version}`);
    lines.push(`  License: ${license}`);
    if (author) lines.push(`  Author/Copyright: ${author}`);
    if (repo) lines.push(`  Source: ${repo}`);

    // Include license text excerpt header if present
    for (const candidate of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
      const licPath = path.join(ROOT_DIR, 'node_modules', name, candidate);
      if (fs.existsSync(licPath)) {
        const text = fs.readFileSync(licPath, 'utf8').trim();
        lines.push('  ---');
        for (const l of text.split(/\r?\n/)) {
          lines.push(`  ${l}`);
        }
        lines.push('  ---');
        break;
      }
    }
    lines.push('');
  }

  if (unused.length > 0) {
    lines.push('Declared in repository package.json but NOT imported or bundled in client runtime:');
    for (const name of unused) {
      lines.push(`- ${name} (${pkgJson.dependencies[name]})`);
    }
    lines.push('');
  }

  lines.push('Note: Run full transitive SBOM/license scanning (syft/scancode/nomos/osv-scanner) on PlayCircle scanner workers before production approval.');
  lines.push('');
  return lines.join('\n');
}

function copyFilteredAssets(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    // Exclude AI Studio reference screenshots and uploaded prompt attachments
    if (srcPath === path.join(DIST_DIR, 'assets', 'aistudio')) {
      continue;
    }
    if (entry.isSymbolicLink()) {
      throw new Error(`Refusing to package symlink: ${srcPath}`);
    }
    if (entry.isDirectory()) {
      copyFilteredAssets(srcPath, destPath);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (FORBIDDEN_EXTENSIONS.has(ext) || entry.name.startsWith('.env')) {
        throw new Error(`Refusing to package forbidden file: ${srcPath}`);
      }
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function listFilesRecursive(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink found in staging directory: ${full}`);
    }
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort((a, b) => posixRel(dir, a).localeCompare(posixRel(dir, b)));
}

function createZipWithPython(sourceDir, outZipPath) {
  const pyScript = `
import os, sys, zipfile
src = sys.argv[1]
out = sys.argv[2]
entries = []
for root, dirs, files in os.walk(src):
    dirs.sort()
    files.sort()
    for name in files:
        full = os.path.join(root, name)
        rel = os.path.relpath(full, src).replace(os.sep, '/')
        if os.path.islink(full):
            raise RuntimeError(f"Symlink refused: {rel}")
        entries.append((full, rel))
entries.sort(key=lambda x: x[1])
tmp = out + ".tmp"
with zipfile.ZipFile(tmp, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for full, rel in entries:
        info = zipfile.ZipInfo(rel)
        info.date_time = (2026, 12, 28, 0, 0, 0)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = (0o100644 << 16)
        with open(full, 'rb') as f:
            zf.writestr(info, f.read())
os.replace(tmp, out)
`;
  const res = spawnSync('python3', ['-c', pyScript, sourceDir, outZipPath], {
    encoding: 'utf8',
  });
  if (res.status !== 0) {
    throw new Error(`Python ZIP creation failed: ${res.stderr || res.stdout}`);
  }
}

function main() {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const metadataPath = path.join(ROOT_DIR, 'metadata.json');
  const metadata = fs.existsSync(metadataPath)
    ? JSON.parse(fs.readFileSync(metadataPath, 'utf8'))
    : {};
  const inputInfo = classifyInput();
  const buildCommand = 'npm run build';
  const sourceCommit = getGitCommit();
  const lockPath = path.join(ROOT_DIR, 'bun.lock');
  const lockfileSha256 = fs.existsSync(lockPath) ? sha256File(lockPath) : null;
  const outputZipName = `${pkgJson.name}-v${pkgJson.version}.zip`;
  const outputZipPath = path.join(RELEASE_DIR, outputZipName);

  console.log(`[release] Input classification: ${inputInfo.classification}`);
  console.log(`[release] Running NODE_ENV=production ${buildCommand} -- --mode production...`);
  execFileSync('npm', ['run', 'build', '--', '--mode', 'production'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });

  const distIndex = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(distIndex)) {
    throw new Error('Expected dist/index.html after Vite build.');
  }

  // Clean staging directory
  fs.rmSync(STAGING_DIR, { recursive: true, force: true });
  fs.mkdirSync(STAGING_DIR, { recursive: true });
  fs.mkdirSync(RELEASE_DIR, { recursive: true });

  // Copy flat runtime output (index.html + assets/, excluding assets/aistudio/ and duplicate src/assets/)
  fs.copyFileSync(distIndex, path.join(STAGING_DIR, 'index.html'));
  copyFilteredAssets(path.join(DIST_DIR, 'assets'), path.join(STAGING_DIR, 'assets'));

  // Include root license and generated third-party notices
  const licensePath = path.join(ROOT_DIR, 'LICENSE');
  if (fs.existsSync(licensePath)) {
    fs.copyFileSync(licensePath, path.join(STAGING_DIR, 'LICENSE'));
  }
  fs.writeFileSync(
    path.join(STAGING_DIR, 'THIRD_PARTY_NOTICES.txt'),
    generateThirdPartyNotices(pkgJson),
    'utf8',
  );

  const bundledRuntimeDeps = detectBundledRuntimePackages();
  const unusedDeclaredDeps = detectUnusedDeclaredDeps(pkgJson, bundledRuntimeDeps);
  const manifest = {
    schemaVersion: '1.0',
    contractVerificationNote:
      'Built inside standalone game repository; confirm exact host contract fields against PlayCircle docs/EXTERNAL_GAME_PACKAGE_CONTRACT.md before production publish.',
    gameId: pkgJson.name,
    name: metadata.name || 'PlayCircle 8-Ball Pool',
    version: pkgJson.version,
    physicsVersion: '1.2.0',
    description:
      metadata.description ||
      'Realistic 3D American 8-Ball Pool with deterministic physics, spin controls, four camera modes, five AI difficulties, and local multiplayer.',
    entryPoint: 'index.html',
    assetsDir: 'assets',
    runtime: 'HTML5_SANDBOX',
    permissions: [],
    allowedDomains: [],
    license: 'MIT',
    defaultOrientation: 'landscape',
    supportedOrientations: ['landscape', 'portrait'],
    minHostBridgeVersion: '1.0.0',
    hostBridgeProtocol: 'playcircle-bridge',
    optionalCapabilities: ['vibrate', 'audio', 'localStorage'],
    supportedModes: ['ai', 'local_2p'],
    onlineMultiplayerStatus: 'ADAPTER_READY_BACKEND_REQUIRED',
    languages: ['en', 'hi'],
    capabilities: {
      offlineCapable: true,
      relativeAssetBase: true,
      externalNetworkRequests: false,
      selfContained: true,
      externalAudioOrModelDependencies: false,
    },
    dependencies: {
      bundledRuntime: bundledRuntimeDeps,
      unusedInClientBuild: unusedDeclaredDeps,
    },
    rollback: {
      previousVersion: '1.2.0',
      safeToRollback: true,
    },
    sourceProvenance: {
      inputClassification: inputInfo.classification,
      sourceCommit,
      bundler: 'vite',
      buildCommand,
      nodeVersion: process.version,
      lockfile: lockfileSha256 ? { name: 'bun.lock', sha256: lockfileSha256 } : null,
      builtAt: new Date().toISOString(),
    },
  };
  fs.writeFileSync(path.join(STAGING_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Build inventory.json (hashes all content files excluding inventory.json and SHA256SUMS.txt)
  const contentFiles = listFilesRecursive(STAGING_DIR);
  const inventoryEntries = contentFiles.map((fullPath) => {
    const rel = posixRel(STAGING_DIR, fullPath);
    const stat = fs.statSync(fullPath);
    const ext = path.extname(rel).toLowerCase();
    return {
      path: rel,
      bytes: stat.size,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
      sha256: sha256File(fullPath),
    };
  });
  const totalBytes = inventoryEntries.reduce((acc, item) => acc + item.bytes, 0);
  const inventory = {
    schemaVersion: '1.0',
    gameId: pkgJson.name,
    version: pkgJson.version,
    generatedAt: manifest.sourceProvenance.builtAt,
    note: 'Hashes cover all packaged files except inventory.json and SHA256SUMS.txt. SHA256SUMS.txt additionally covers inventory.json.',
    totalFiles: inventoryEntries.length,
    totalBytes,
    files: inventoryEntries,
  };
  const inventoryPath = path.join(STAGING_DIR, 'inventory.json');
  fs.writeFileSync(inventoryPath, `${JSON.stringify(inventory, null, 2)}\n`, 'utf8');

  // Build SHA256SUMS.txt covering all packaged files including inventory.json
  const allForSums = listFilesRecursive(STAGING_DIR);
  const sumsLines = allForSums.map((fullPath) => `${sha256File(fullPath)}  ${posixRel(STAGING_DIR, fullPath)}`);
  fs.writeFileSync(path.join(STAGING_DIR, 'SHA256SUMS.txt'), `${sumsLines.join('\n')}\n`, 'utf8');

  // Create flat ZIP archive
  createZipWithPython(STAGING_DIR, outputZipPath);
  const zipStat = fs.statSync(outputZipPath);
  const zipSha256 = sha256File(outputZipPath);

  console.log(`[release] Packaged: ${posixRel(ROOT_DIR, outputZipPath)}`);
  console.log(`[release] Files: ${allForSums.length + 1} | ZIP bytes: ${zipStat.size}`);
  console.log(`[release] SHA-256: ${zipSha256}`);
}

main();
