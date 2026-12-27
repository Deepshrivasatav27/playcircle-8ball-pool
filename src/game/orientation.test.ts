import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SETTINGS,
  normalizeScreenOrientation,
  resolveEffectiveOrientation,
  tryApplyNativeOrientationLock,
} from './services';

test('default screen orientation is landscape', () => {
  assert.equal(DEFAULT_SETTINGS.screenOrientation, 'landscape');
});

test('normalizeScreenOrientation accepts portrait and falls back to landscape', () => {
  assert.equal(normalizeScreenOrientation('portrait'), 'portrait');
  assert.equal(normalizeScreenOrientation('landscape'), 'landscape');
  assert.equal(normalizeScreenOrientation(undefined), 'landscape');
  assert.equal(normalizeScreenOrientation('invalid'), 'landscape');
  assert.equal(normalizeScreenOrientation(null), 'landscape');
});

test('resolveEffectiveOrientation presents landscape full-bleed by default on wide screens', () => {
  const res = resolveEffectiveOrientation('landscape', 1440, 900);
  assert.equal(res.effective, 'landscape');
  assert.equal(res.usePortraitStage, false);
});

test('resolveEffectiveOrientation presents centered portrait stage when portrait chosen on desktop', () => {
  const res = resolveEffectiveOrientation('portrait', 1440, 900);
  assert.equal(res.effective, 'portrait');
  assert.equal(res.usePortraitStage, true);
});

test('resolveEffectiveOrientation uses full viewport when portrait chosen on portrait mobile', () => {
  const res = resolveEffectiveOrientation('portrait', 390, 844);
  assert.equal(res.effective, 'portrait');
  assert.equal(res.usePortraitStage, false);
});

test('resolveEffectiveOrientation safely adapts to portrait layout on narrow unrotated browser when preference is landscape', () => {
  const res = resolveEffectiveOrientation('landscape', 390, 844);
  assert.equal(res.effective, 'portrait');
  assert.equal(res.usePortraitStage, false);
});

test('tryApplyNativeOrientationLock is safe no-op in non-browser / desktop environments', () => {
  assert.doesNotThrow(() => tryApplyNativeOrientationLock('landscape'));
  assert.doesNotThrow(() => tryApplyNativeOrientationLock('portrait'));
});
