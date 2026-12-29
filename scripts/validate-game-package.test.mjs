import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const VALIDATOR = path.resolve('scripts/validate-game-package.mjs');

function sha256(str) {
  return crypto.createHash('sha256').update(Buffer.from(str, 'utf8')).digest('hex');
}

function makeZip(zipPath, entries) {
  const spec = JSON.stringify(entries);
  const py = `
import json, sys, zipfile
out = sys.argv[1]
entries = json.loads(sys.argv[2])
with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for item in entries:
        info = zipfile.ZipInfo(item["name"])
        info.date_time = (2026, 12, 28, 0, 0, 0)
        info.compress_type = zipfile.ZIP_DEFLATED
        mode = int(item.get("mode", 0o100644))
        info.external_attr = (mode << 16)
        if item.get("encrypted"):
            info.flag_bits |= 0x1
        zf.writestr(info, item["content"].encode("utf-8"))
`;
  const res = spawnSync('python3', ['-c', py, zipPath, spec], { encoding: 'utf8' });
  assert.equal(res.status, 0, `makeZip failed: ${res.stderr}`);
}

function runValidator(zipPath) {
  const res = spawnSync(process.execPath, [VALIDATOR, zipPath, '--json'], { encoding: 'utf8' });
  return { exitCode: res.status, report: JSON.parse(res.stdout) };
}

function buildValidEntries(overrides = {}) {
  const indexHtml = overrides.indexHtml ?? '<!doctype html><html><head></head><body><script type="module" src="./assets/app.js"></script></body></html>';
  const appJs = overrides.appJs ?? 'console.log("ok");';
  const manifestObj = overrides.manifest ?? {
    schemaVersion: '1.0',
    gameId: 'sample-game',
    name: 'Sample Game',
    version: '1.0.0',
    entryPoint: 'index.html',
    runtime: 'HTML5_SANDBOX',
    permissions: [],
    allowedDomains: [],
  };
  const manifestStr = JSON.stringify(manifestObj, null, 2);
  const contentFiles = [
    { name: 'assets/app.js', content: appJs },
    { name: 'index.html', content: indexHtml },
    { name: 'manifest.json', content: manifestStr },
  ];
  const invObj = {
    schemaVersion: '1.0',
    files: contentFiles.map((f) => ({
      path: f.name,
      bytes: Buffer.byteLength(f.content, 'utf8'),
      mimeType: 'text/plain',
      sha256: overrides.tamperHash && f.name === 'assets/app.js' ? '0'.repeat(64) : sha256(f.content),
    })),
  };
  const invStr = JSON.stringify(invObj, null, 2);
  const sums = [...contentFiles, { name: 'inventory.json', content: invStr }]
    .map((f) => `${sha256(f.content)}  ${f.name}`)
    .join('\n') + '\n';
  return [
    ...contentFiles,
    { name: 'inventory.json', content: invStr },
    { name: 'SHA256SUMS.txt', content: sums },
    ...(overrides.extra ?? []),
  ];
}

function withTmpZip(entries, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-pkg-test-'));
  const zipPath = path.join(dir, 'pkg.zip');
  try {
    makeZip(zipPath, entries);
    fn(zipPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('validator accepts valid flat release package', () => {
  withTmpZip(buildValidEntries(), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 0);
    assert.equal(report.pass, true);
  });
});

test('validator rejects nested archive', () => {
  withTmpZip(buildValidEntries({ extra: [{ name: 'nested.zip', content: 'PK' }] }), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'NESTED_ARCHIVE'));
  });
});

test('validator rejects path traversal entry', () => {
  withTmpZip(buildValidEntries({ extra: [{ name: '../evil.txt', content: 'x' }] }), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'PATH_TRAVERSAL'));
  });
});

test('validator rejects duplicate normalized paths (case collision)', () => {
  withTmpZip(buildValidEntries({ extra: [{ name: 'INDEX.HTML', content: 'dup' }] }), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'DUPLICATE_NORMALIZED_PATH'));
  });
});

test('validator rejects symlink entry', () => {
  withTmpZip(buildValidEntries({ extra: [{ name: 'link', content: '/etc/passwd', mode: 0o120777 }] }), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'SYMLINK_ENTRY'));
  });
});

test('validator rejects corrupted ZIP file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-pkg-corrupt-'));
  const zipPath = path.join(dir, 'bad.zip');
  try {
    fs.writeFileSync(zipPath, 'not a zip file');
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'INVALID_ARCHIVE'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validator rejects missing referenced asset in index.html', () => {
  const entries = buildValidEntries({
    indexHtml: '<!doctype html><html><body><script type="module" src="./assets/missing.js"></script></body></html>',
  });
  withTmpZip(entries, (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'MISSING_REFERENCED_ASSET'));
  });
});

test('validator rejects tampered SHA-256 inventory checksum', () => {
  withTmpZip(buildValidEntries({ tamperHash: true }), (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'CHECKSUM_MISMATCH'));
  });
});

test('validator rejects disallowed permission and invalid allowedDomains', () => {
  const entries = buildValidEntries({
    manifest: {
      schemaVersion: '1.0',
      gameId: 'sample-game',
      name: 'Sample',
      version: '1.0.0',
      entryPoint: 'index.html',
      runtime: 'HTML5_SANDBOX',
      permissions: ['camera'],
      allowedDomains: ['*.evil.com'],
    },
  });
  withTmpZip(entries, (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'DISALLOWED_PERMISSION'));
    assert.ok(report.findings.some((f) => f.code === 'INVALID_DOMAIN'));
  });
});

test('validator rejects dangerous sinks and hardcoded secret patterns', () => {
  const entries = buildValidEntries({
    appJs: 'const k = "AIzaSy' + 'A'.repeat(33) + '"; eval("1+1"); window.parent.postMessage({}, "*");',
  });
  withTmpZip(entries, (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'SECRET_GOOGLE_API_KEY'));
    assert.ok(report.findings.some((f) => f.code === 'EVAL_CALL'));
    assert.ok(report.findings.some((f) => f.code === 'WILDCARD_POSTMESSAGE'));
  });
});

test('validator rejects wrapped dist/ archive lacking root index.html and manifest.json', () => {
  withTmpZip([{ name: 'dist/index.html', content: '<html></html>' }], (zipPath) => {
    const { exitCode, report } = runValidator(zipPath);
    assert.equal(exitCode, 1);
    assert.ok(report.findings.some((f) => f.code === 'MISSING_INDEX_HTML'));
    assert.ok(report.findings.some((f) => f.code === 'MISSING_MANIFEST'));
  });
});
