#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LIMITS = {
  maxEntries: 500,
  maxSingleBytes: 25 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  maxRatio: 100,
  ratioCheckMinBytes: 1024,
};

const NESTED_ARCHIVE_EXTS = new Set([
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.rar', '.7z',
  '.jar', '.war', '.ear', '.whl',
]);

const FORBIDDEN_EXTS = new Set([
  '.pem', '.key', '.p12', '.pfx', '.exe', '.dll', '.so', '.dylib',
  '.sh', '.bat', '.cmd', '.ps1', '.map',
]);

const FORBIDDEN_SEGMENTS = new Set(['.git', 'node_modules', '__MACOSX']);

const ALLOWED_MANIFEST_PERMISSIONS = new Set([]);

const SECRET_PATTERNS = [
  { id: 'google_api_key', regex: /AIza[0-9A-Za-z_-]{35}/ },
  { id: 'openai_like_key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { id: 'github_pat', regex: /\bgh[pousr]_[A-Za-z0-9]{36}\b/ },
  { id: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'private_key_block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

const BENIGN_URL_PREFIXES = [
  'http://www.w3.org/',
  'https://www.w3.org/',
  'https://react.dev/',
  'https://reactjs.org/',
  'https://threejs.org/',
  'https://github.com/',
  'https://opensource.org/',
  'http://www.apache.org/',
  'https://www.apache.org/',
  'https://lucide.dev/',
  'https://spdx.org/',
  'https://mozilla.org/',
];

const PY_INSPECT = `
import hashlib, json, stat, sys, zipfile

zip_path = sys.argv[1]
max_entries = int(sys.argv[2])
max_single = int(sys.argv[3])
max_total = int(sys.argv[4])

out = {
    "ok": True,
    "error": None,
    "entries": [],
    "totalUncompressed": 0,
    "totalCompressed": 0,
}

try:
    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > max_entries:
            out["ok"] = False
            out["error"] = f"Entry count {len(infos)} exceeds limit {max_entries}"
            print(json.dumps(out))
            sys.exit(0)
        total_u = 0
        total_c = 0
        for info in infos:
            mode = (info.external_attr >> 16) & 0o170000
            is_dir = info.is_dir()
            is_symlink = (mode == stat.S_IFLNK)
            is_special = (mode != 0 and mode not in (stat.S_IFREG, stat.S_IFDIR, stat.S_IFLNK))
            is_encrypted = bool(info.flag_bits & 0x1)
            total_u += info.file_size
            total_c += info.compress_size
            entry = {
                "filename": info.filename,
                "isDir": is_dir,
                "isSymlink": is_symlink,
                "isSpecial": is_special,
                "isEncrypted": is_encrypted,
                "fileSize": info.file_size,
                "compressSize": info.compress_size,
                "sha256": None,
                "text": None,
            }
            if not is_dir and not is_symlink and not is_special and not is_encrypted:
                if info.file_size <= max_single and total_u <= max_total:
                    # Enforce max read size to protect against lying zip headers
                    with zf.open(info, "r") as f:
                        chunks = []
                        read_bytes = 0
                        while True:
                            chunk = f.read(65536)
                            if not chunk:
                                break
                            read_bytes += len(chunk)
                            if read_bytes > max_single:
                                out["ok"] = False
                                out["error"] = f"Decompressed size exceeds limit for {info.filename}"
                                print(json.dumps(out))
                                sys.exit(0)
                            chunks.append(chunk)
                    data = b"".join(chunks)
                    entry["actualSize"] = len(data)
                    entry["sha256"] = hashlib.sha256(data).hexdigest()
                    lower = info.filename.lower()
                    if lower.endswith((".html", ".htm", ".js", ".mjs", ".cjs", ".css", ".json", ".txt", ".svg")):
                        entry["text"] = data.decode("utf-8", errors="replace")
            out["entries"].append(entry)
        out["totalUncompressed"] = total_u
        out["totalCompressed"] = total_c
except zipfile.BadZipFile as e:
    out["ok"] = False
    out["error"] = f"Corrupt or invalid ZIP: {e}"
except Exception as e:
    out["ok"] = False
    out["error"] = f"ZIP inspection failed: {e}"

print(json.dumps(out))
`;

function hasControlOrBidiChars(name) {
  for (const ch of name) {
    const code = ch.codePointAt(0);
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      return true;
    }
  }
  return false;
}

function getExtLower(p) {
  const idx = p.lastIndexOf('.');
  if (idx === -1) return '';
  const slash = p.lastIndexOf('/');
  if (idx < slash) return '';
  return p.slice(idx).toLowerCase();
}

function isAllowedUrlHost(rawUrl, allowedDomains) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return allowedDomains.some((d) => parsed.hostname === d || parsed.hostname.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function isBenignReferenceUrl(rawUrl) {
  return BENIGN_URL_PREFIXES.some((prefix) => rawUrl.startsWith(prefix));
}

function validateZipPackage(zipPath) {
  const resolved = path.resolve(zipPath);
  const gates = [];
  const findings = [];
  const warnings = [];

  const fail = (gate, code, detail) => {
    findings.push({ gate, code, detail });
  };

  if (!fs.existsSync(resolved)) {
    return {
      pass: false,
      zipPath: resolved,
      gates: [{ gate: 'ARCHIVE_EXISTS', status: 'FAIL', detail: 'ZIP file does not exist' }],
      findings: [{ gate: 'ARCHIVE_EXISTS', code: 'FILE_NOT_FOUND', detail: resolved }],
      warnings,
    };
  }

  const pyRes = spawnSync(
    'python3',
    ['-c', PY_INSPECT, resolved, String(LIMITS.maxEntries), String(LIMITS.maxSingleBytes), String(LIMITS.maxTotalBytes)],
    { encoding: 'utf8', maxBuffer: 120 * 1024 * 1024 },
  );

  if (pyRes.status !== 0) {
    return {
      pass: false,
      zipPath: resolved,
      gates: [{ gate: 'ZIP_INSPECTION', status: 'FAIL', detail: pyRes.stderr || 'Python failed' }],
      findings: [{ gate: 'ZIP_INSPECTION', code: 'INSPECTOR_ERROR', detail: pyRes.stderr || pyRes.stdout }],
      warnings,
    };
  }

  const parsed = JSON.parse(pyRes.stdout);
  if (!parsed.ok) {
    return {
      pass: false,
      zipPath: resolved,
      gates: [{ gate: 'ZIP_STRUCTURE', status: 'FAIL', detail: parsed.error }],
      findings: [{ gate: 'ZIP_STRUCTURE', code: 'INVALID_ARCHIVE', detail: parsed.error }],
      warnings,
    };
  }

  const entries = parsed.entries;
  const filesByPath = new Map();
  const seenNormalized = new Map();

  // Gate 1: Archive structure & path security
  const g1Start = findings.length;
  if (parsed.totalUncompressed > LIMITS.maxTotalBytes) {
    fail('ZIP_STRUCTURE', 'ZIP_BOMB_TOTAL_SIZE', `Total uncompressed ${parsed.totalUncompressed} exceeds ${LIMITS.maxTotalBytes}`);
  }
  for (const e of entries) {
    const raw = e.filename;
    if (e.isEncrypted) {
      fail('ZIP_STRUCTURE', 'ENCRYPTED_ENTRY', `Encrypted entry rejected: ${raw}`);
      continue;
    }
    if (e.isSymlink) {
      fail('ZIP_STRUCTURE', 'SYMLINK_ENTRY', `Symlink rejected: ${raw}`);
      continue;
    }
    if (e.isSpecial) {
      fail('ZIP_STRUCTURE', 'SPECIAL_FILE_ENTRY', `Special file rejected: ${raw}`);
      continue;
    }
    if (hasControlOrBidiChars(raw)) {
      fail('ZIP_STRUCTURE', 'UNSAFE_FILENAME_CHARS', `Control or bidi chars in path: ${JSON.stringify(raw)}`);
      continue;
    }
    if (raw.includes('\\') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
      fail('ZIP_STRUCTURE', 'UNSAFE_PATH', `Absolute, drive-letter, or backslash path rejected: ${raw}`);
      continue;
    }
    const segments = raw.split('/').filter((s) => s.length > 0);
    if (segments.some((s) => s === '..' || s === '.')) {
      fail('ZIP_STRUCTURE', 'PATH_TRAVERSAL', `Path traversal rejected: ${raw}`);
      continue;
    }
    if (segments.some((s) => FORBIDDEN_SEGMENTS.has(s))) {
      fail('ZIP_STRUCTURE', 'FORBIDDEN_DIRECTORY', `Forbidden directory segment in path: ${raw}`);
    }
    const baseName = segments[segments.length - 1] ?? '';
    if (baseName === '.env' || baseName.startsWith('.env.')) {
      fail('ZIP_STRUCTURE', 'FORBIDDEN_ENV_FILE', `Environment file rejected: ${raw}`);
    }
    const normalized = raw.toLowerCase();
    if (seenNormalized.has(normalized)) {
      fail('ZIP_STRUCTURE', 'DUPLICATE_NORMALIZED_PATH', `Duplicate normalized entry: ${raw} collides with ${seenNormalized.get(normalized)}`);
    } else {
      seenNormalized.set(normalized, raw);
    }
    if (e.isDir) continue;

    if (e.fileSize > LIMITS.maxSingleBytes) {
      fail('ZIP_STRUCTURE', 'ENTRY_TOO_LARGE', `File ${raw} (${e.fileSize}B) exceeds ${LIMITS.maxSingleBytes}B`);
    }
    if (e.fileSize >= LIMITS.ratioCheckMinBytes && e.compressSize > 0) {
      const ratio = e.fileSize / e.compressSize;
      if (ratio > LIMITS.maxRatio) {
        fail('ZIP_STRUCTURE', 'ZIP_BOMB_RATIO', `File ${raw} compression ratio ${ratio.toFixed(1)} exceeds ${LIMITS.maxRatio}`);
      }
    }
    const ext = getExtLower(raw);
    if (NESTED_ARCHIVE_EXTS.has(ext)) {
      fail('ZIP_STRUCTURE', 'NESTED_ARCHIVE', `Nested archive rejected: ${raw}`);
    }
    if (FORBIDDEN_EXTS.has(ext)) {
      fail('ZIP_STRUCTURE', 'FORBIDDEN_EXTENSION', `Forbidden file extension rejected: ${raw}`);
    }
    filesByPath.set(raw, e);
  }
  gates.push({
    gate: 'ZIP_STRUCTURE',
    status: findings.length === g1Start ? 'PASS' : 'FAIL',
    detail: `${filesByPath.size} regular files inspected (${parsed.totalUncompressed} uncompressed bytes)`,
  });

  // Gate 2: Flat runtime root & entry point
  const g2Start = findings.length;
  const indexEntry = filesByPath.get('index.html');
  const manifestEntry = filesByPath.get('manifest.json');
  if (!indexEntry) {
    fail('RUNTIME_ROOT', 'MISSING_INDEX_HTML', 'Root index.html is missing (do not wrap inside dist/ or subfolder)');
  }
  if (!manifestEntry) {
    fail('RUNTIME_ROOT', 'MISSING_MANIFEST', 'Root manifest.json is missing');
  }
  gates.push({
    gate: 'RUNTIME_ROOT',
    status: findings.length === g2Start ? 'PASS' : 'FAIL',
    detail: indexEntry && manifestEntry ? 'Flat root index.html and manifest.json present' : 'Missing required root files',
  });

  // Gate 3: Manifest v1.0 schema validation
  const g3Start = findings.length;
  let manifest = null;
  let allowedDomains = [];
  if (manifestEntry?.text) {
    try {
      manifest = JSON.parse(manifestEntry.text);
      const requiredStrings = ['schemaVersion', 'gameId', 'name', 'version', 'entryPoint', 'runtime'];
      for (const field of requiredStrings) {
        if (typeof manifest[field] !== 'string' || !manifest[field].trim()) {
          fail('MANIFEST_V1', 'MISSING_FIELD', `manifest.json missing non-empty string field '${field}'`);
        }
      }
      if (manifest.schemaVersion !== '1.0' && manifest.schemaVersion !== '1.0.0') {
        fail('MANIFEST_V1', 'INVALID_SCHEMA_VERSION', `Unexpected schemaVersion: ${manifest.schemaVersion}`);
      }
      if (manifest.runtime !== 'HTML5_SANDBOX') {
        fail('MANIFEST_V1', 'INVALID_RUNTIME', `Expected runtime 'HTML5_SANDBOX', got '${manifest.runtime}'`);
      }
      if (manifest.entryPoint && !filesByPath.has(manifest.entryPoint)) {
        fail('MANIFEST_V1', 'MISSING_ENTRY_POINT', `Manifest entryPoint '${manifest.entryPoint}' not found in archive`);
      }
      if (!Array.isArray(manifest.permissions)) {
        fail('MANIFEST_V1', 'INVALID_PERMISSIONS', 'manifest.json permissions must be an array');
      } else {
        for (const perm of manifest.permissions) {
          if (typeof perm !== 'string' || !ALLOWED_MANIFEST_PERMISSIONS.has(perm)) {
            fail('MANIFEST_V1', 'DISALLOWED_PERMISSION', `Disallowed or unapproved permission requested: ${String(perm)}`);
          }
        }
      }
      if (!Array.isArray(manifest.allowedDomains)) {
        fail('MANIFEST_V1', 'INVALID_ALLOWED_DOMAINS', 'manifest.json allowedDomains must be an array');
      } else {
        for (const dom of manifest.allowedDomains) {
          if (typeof dom !== 'string' || !dom || dom.includes('*') || dom.includes('://') || dom.includes('/')) {
            fail('MANIFEST_V1', 'INVALID_DOMAIN', `Invalid allowedDomains entry: ${String(dom)}`);
          } else {
            allowedDomains.push(dom.toLowerCase());
          }
        }
      }
    } catch (err) {
      fail('MANIFEST_V1', 'INVALID_JSON', `manifest.json parse error: ${err.message}`);
    }
  }
  gates.push({
    gate: 'MANIFEST_V1',
    status: findings.length === g3Start ? 'PASS' : 'FAIL',
    detail: manifest ? `gameId=${manifest.gameId} v${manifest.version} runtime=${manifest.runtime}` : 'Invalid or missing manifest',
  });

  // Gate 4: Relative assets & external link check in index.html
  const g4Start = findings.length;
  if (indexEntry?.text) {
    const html = indexEntry.text;
    if (/<script\b[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/i.test(html)) {
      fail('ENTRY_ASSETS', 'INLINE_SCRIPT', 'Inline <script> body detected in index.html');
    }
    const attrRegex = /\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    let m;
    while ((m = attrRegex.exec(html)) !== null) {
      const ref = (m[1] ?? m[2] ?? '').trim();
      if (!ref || ref.startsWith('#') || ref.startsWith('data:image/')) continue;
      if (/^(?:javascript|vbscript|data):/i.test(ref)) {
        fail('ENTRY_ASSETS', 'UNSAFE_URI_SCHEME', `Unsafe URI scheme in index.html: ${ref}`);
        continue;
      }
      if (/^https?:\/\//i.test(ref)) {
        if (!isAllowedUrlHost(ref, allowedDomains)) {
          fail('ENTRY_ASSETS', 'UNDECLARED_EXTERNAL_ASSET', `External URL in index.html not in allowedDomains: ${ref}`);
        }
        continue;
      }
      if (ref.startsWith('//')) {
        fail('ENTRY_ASSETS', 'PROTOCOL_RELATIVE_URL', `Protocol-relative URL disallowed: ${ref}`);
        continue;
      }
      const cleanRef = ref.replace(/^\.\//, '').split(/[?#]/)[0];
      if (cleanRef.startsWith('/')) {
        fail('ENTRY_ASSETS', 'ROOT_ABSOLUTE_ASSET', `Use relative ./ paths in sandboxed index.html, found: ${ref}`);
        continue;
      }
      if (!filesByPath.has(cleanRef)) {
        fail('ENTRY_ASSETS', 'MISSING_REFERENCED_ASSET', `Asset referenced in index.html missing from ZIP: ${cleanRef}`);
      }
    }
  }
  gates.push({
    gate: 'ENTRY_ASSETS',
    status: findings.length === g4Start ? 'PASS' : 'FAIL',
    detail: findings.length === g4Start ? 'All index.html references resolve locally with zero external dependencies' : 'Asset/URL issues found',
  });

  // Gate 5: Inventory & SHA-256 checksum verification
  const g5Start = findings.length;
  const inventoryEntry = filesByPath.get('inventory.json');
  const sumsEntry = filesByPath.get('SHA256SUMS.txt');
  if (!inventoryEntry?.text) {
    fail('INVENTORY_CHECKSUMS', 'MISSING_INVENTORY', 'Root inventory.json is missing');
  } else {
    try {
      const inv = JSON.parse(inventoryEntry.text);
      if (!Array.isArray(inv.files)) {
        fail('INVENTORY_CHECKSUMS', 'INVALID_INVENTORY_SCHEMA', 'inventory.json files must be an array');
      } else {
        const listedPaths = new Set();
        for (const item of inv.files) {
          if (!item || typeof item.path !== 'string' || typeof item.sha256 !== 'string' || typeof item.bytes !== 'number') {
            fail('INVENTORY_CHECKSUMS', 'INVALID_INVENTORY_ENTRY', 'Malformed inventory.json file entry');
            continue;
          }
          listedPaths.add(item.path);
          const actual = filesByPath.get(item.path);
          if (!actual) {
            fail('INVENTORY_CHECKSUMS', 'INVENTORY_MISSING_FILE', `Listed file missing from ZIP: ${item.path}`);
            continue;
          }
          if (actual.actualSize !== item.bytes) {
            fail('INVENTORY_CHECKSUMS', 'SIZE_MISMATCH', `Byte size mismatch for ${item.path}: expected ${item.bytes}, got ${actual.actualSize}`);
          }
          if (actual.sha256 !== item.sha256) {
            fail('INVENTORY_CHECKSUMS', 'CHECKSUM_MISMATCH', `SHA-256 mismatch for ${item.path}`);
          }
        }
        for (const rel of filesByPath.keys()) {
          if (rel === 'inventory.json' || rel === 'SHA256SUMS.txt') continue;
          if (!listedPaths.has(rel)) {
            fail('INVENTORY_CHECKSUMS', 'UNLISTED_FILE', `File in ZIP missing from inventory.json: ${rel}`);
          }
        }
      }
    } catch (err) {
      fail('INVENTORY_CHECKSUMS', 'INVALID_INVENTORY_JSON', `inventory.json parse error: ${err.message}`);
    }
  }
  if (sumsEntry?.text) {
    const lines = sumsEntry.text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    for (const line of lines) {
      const m = /^([0-9a-f]{64})  (.+)$/.exec(line);
      if (!m) {
        fail('INVENTORY_CHECKSUMS', 'INVALID_SUMS_LINE', `Malformed SHA256SUMS.txt line: ${line}`);
        continue;
      }
      const [, expectedHash, rel] = m;
      const actual = filesByPath.get(rel);
      if (!actual) {
        fail('INVENTORY_CHECKSUMS', 'SUMS_MISSING_FILE', `SHA256SUMS.txt file missing from ZIP: ${rel}`);
      } else if (actual.sha256 !== expectedHash) {
        fail('INVENTORY_CHECKSUMS', 'SUMS_HASH_MISMATCH', `SHA256SUMS.txt mismatch for ${rel}`);
      }
    }
  } else {
    warnings.push('SHA256SUMS.txt not present');
  }
  gates.push({
    gate: 'INVENTORY_CHECKSUMS',
    status: findings.length === g5Start ? 'PASS' : 'FAIL',
    detail: findings.length === g5Start ? 'All packaged files match inventory.json and SHA256SUMS.txt' : 'Inventory/checksum mismatch',
  });

  // Gate 6: Static security scan (secrets, wildcard postMessage, debug globals, active dangerous execution)
  const g6Start = findings.length;
  for (const [rel, e] of filesByPath.entries()) {
    if (!e.text) continue;
    const ext = getExtLower(rel);
    const isCode = ext === '.js' || ext === '.mjs' || ext === '.cjs' || ext === '.html' || ext === '.htm';
    if (isCode || ext === '.json' || ext === '.txt' || ext === '.css' || ext === '.svg') {
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(e.text)) {
          fail('STATIC_SECURITY', `SECRET_${pat.id.toUpperCase()}`, `Potential secret pattern (${pat.id}) found in ${rel}`);
        }
      }
    }
    if (!isCode) continue;

    if (/\beval\s*\(/.test(e.text)) {
      fail('STATIC_SECURITY', 'EVAL_CALL', `Direct eval() call found in ${rel}`);
    }
    if (/new\s+Function\s*\(/.test(e.text)) {
      fail('STATIC_SECURITY', 'NEW_FUNCTION_CALL', `new Function() call found in ${rel}`);
    }
    if (/document\.write\s*\(/.test(e.text)) {
      fail('STATIC_SECURITY', 'DOCUMENT_WRITE', `document.write() call found in ${rel}`);
    }
    if (/\.postMessage\s*\([^)]*,\s*["']\*["']\s*\)/.test(e.text)) {
      fail('STATIC_SECURITY', 'WILDCARD_POSTMESSAGE', `Wildcard postMessage(..., '*') found in ${rel}`);
    }
    if (/VITE_GEMINI_API_KEY/.test(e.text)) {
      fail('STATIC_SECURITY', 'CLIENT_GEMINI_KEY_REF', `VITE_GEMINI_API_KEY reference found in ${rel}`);
    }
    if (/__POOL_DEBUG__/.test(e.text)) {
      fail('STATIC_SECURITY', 'DEBUG_GLOBAL_IN_PROD', `Development global __POOL_DEBUG__ found in production file ${rel}`);
    }
    if (/\bjsxDEV\b/.test(e.text) || /\/app\/applet\//.test(e.text)) {
      fail('STATIC_SECURITY', 'DEV_BUNDLE_LEAK', `Development bundle artifacts (jsxDEV or local build path) found in ${rel}`);
    }
    // Note: check external HTTP(S) URLs inside executable code, ignoring benign namespace/vendor docs strings
    const urlMatches = e.text.match(/https?:\/\/[A-Za-z0-9.-]+(?:\/[^\s"'`<>)]*)?/g) || [];
    for (const u of new Set(urlMatches)) {
      if (isBenignReferenceUrl(u) || isAllowedUrlHost(u, allowedDomains)) continue;
      warnings.push(`External URL string literal in ${rel}: ${u}`);
    }
  }
  gates.push({
    gate: 'STATIC_SECURITY',
    status: findings.length === g6Start ? 'PASS' : 'FAIL',
    detail: findings.length === g6Start ? 'No hardcoded secrets, eval/Function/document.write, or wildcard postMessage detected' : 'Static security findings detected',
  });

  return {
    pass: findings.length === 0,
    zipPath: resolved,
    entryCount: filesByPath.size,
    totalUncompressedBytes: parsed.totalUncompressed,
    gates,
    findings,
    warnings,
  };
}

function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const target = args.find((a) => !a.startsWith('--'));
  if (!target) {
    console.error('Usage: node scripts/validate-game-package.mjs <path-to-zip> [--json]');
    process.exit(2);
  }
  const result = validateZipPackage(target);
  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`[validate] Package: ${path.relative(process.cwd(), result.zipPath)}`);
    for (const g of result.gates) {
      console.log(`  [${g.status}] ${g.gate}: ${g.detail}`);
    }
    if (result.warnings.length > 0) {
      console.log(`[validate] Warnings (${result.warnings.length}):`);
      for (const w of result.warnings) {
        console.log(`  - ${w}`);
      }
    }
    if (result.findings.length > 0) {
      console.log(`[validate] Findings (${result.findings.length}):`);
      for (const f of result.findings) {
        console.log(`  - [${f.gate}] ${f.code}: ${f.detail}`);
      }
    }
    console.log(`[validate] Overall: ${result.pass ? 'PASS' : 'FAIL'}`);
  }
  process.exit(result.pass ? 0 : 1);
}

main();
