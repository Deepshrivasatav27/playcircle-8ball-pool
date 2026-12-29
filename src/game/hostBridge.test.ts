import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GAME_ID,
  HOST_BRIDGE_PROTOCOL_VERSION,
  PlayCircleHostBridge,
  isAllowedHostOrigin,
  parseHostEnvelope,
  validateHostPlayer,
} from './hostBridge.ts';

test('isAllowedHostOrigin accepts exact allowlisted origins and rejects wildcards, null, and spoofs', () => {
  const allow = ['https://playcircle.app', 'https://admin.playcircle.app'];
  assert.equal(isAllowedHostOrigin('https://playcircle.app', allow), true);
  assert.equal(isAllowedHostOrigin('https://admin.playcircle.app', allow), true);
  assert.equal(isAllowedHostOrigin('https://playcircle.app.evil.com', allow), false);
  assert.equal(isAllowedHostOrigin('http://playcircle.app', allow), false);
  assert.equal(isAllowedHostOrigin('null', allow), false);
  assert.equal(isAllowedHostOrigin('*', allow), false);
  assert.equal(isAllowedHostOrigin('https://anything.com', ['*']), false);
});

test('parseHostEnvelope validates protocol, gameId, timestamp, and payload bounds', () => {
  const valid = {
    protocol: 'playcircle-bridge',
    version: HOST_BRIDGE_PROTOCOL_VERSION,
    gameId: GAME_ID,
    type: 'HOST_PAUSE',
    timestamp: Date.now(),
  };
  assert.ok(parseHostEnvelope(valid));
  assert.equal(parseHostEnvelope({ ...valid, protocol: 'other' }), null);
  assert.equal(parseHostEnvelope({ ...valid, gameId: 'different-game' }), null);
  assert.equal(parseHostEnvelope({ ...valid, gameId: '*' }), null);
  assert.equal(parseHostEnvelope({ ...valid, timestamp: NaN }), null);
  assert.equal(parseHostEnvelope({ ...valid, payload: 'x'.repeat(20_000) }), null);
  assert.equal(parseHostEnvelope(null), null);
});

test('validateHostPlayer sanitizes URLs and blocks javascript/data schemes', () => {
  const ok = validateHostPlayer({
    playerId: 'pc_123',
    displayName: 'Arjun',
    rating: 1400,
    avatarUrl: 'https://cdn.playcircle.app/a.png',
    verifiedByHost: true,
  });
  assert.ok(ok);
  assert.equal(ok.avatarUrl, 'https://cdn.playcircle.app/a.png');
  assert.equal(ok.verifiedByHost, true);

  const unsafe = validateHostPlayer({
    playerId: 'pc_456',
    displayName: 'Test',
    avatarUrl: 'javascript:alert(1)',
    verifiedByHost: false,
  });
  assert.ok(unsafe);
  assert.equal(unsafe.avatarUrl, undefined);
  assert.equal(unsafe.verifiedByHost, false);
});

test('PlayCircleHostBridge rejects untrusted origins and enforces authenticated host init', () => {
  let paused = 0;
  let resumed = 0;
  let revoked = 0;

  const bridge = new PlayCircleHostBridge({
    allowedOrigins: ['https://playcircle.app'],
    callbacks: {
      onPause: () => { paused += 1; },
      onResume: () => { resumed += 1; },
      onSessionRevoked: () => { revoked += 1; },
    },
  });

  // Untrusted origin must be ignored
  assert.equal(
    bridge.handleMessage({
      origin: 'https://evil.example',
      data: {
        protocol: 'playcircle-bridge',
        version: '1.0.0',
        gameId: GAME_ID,
        type: 'HOST_INIT_ACK',
        timestamp: Date.now(),
        payload: { hostVersion: '1.0.0', authState: 'authenticated' },
      },
    } as MessageEvent),
    false,
  );
  assert.equal(bridge.getState().connected, false);

  // Trusted init with unverified player fails closed to unauthenticated
  assert.equal(
    bridge.handleMessage({
      origin: 'https://playcircle.app',
      data: {
        protocol: 'playcircle-bridge',
        version: '1.0.0',
        gameId: GAME_ID,
        type: 'HOST_INIT_ACK',
        timestamp: Date.now(),
        payload: {
          hostVersion: '1.0.0',
          authState: 'authenticated',
          player: { playerId: 'fake', displayName: 'Spoof', verifiedByHost: false },
        },
      },
    } as MessageEvent),
    true,
  );
  assert.equal(bridge.getState().connected, true);
  assert.equal(bridge.getState().authState, 'unauthenticated');
  assert.equal(bridge.getState().player, null);

  // Host pause/resume/revoke work after trusted init
  assert.equal(
    bridge.handleMessage({
      origin: 'https://playcircle.app',
      data: {
        protocol: 'playcircle-bridge',
        version: '1.0.0',
        gameId: GAME_ID,
        type: 'HOST_PAUSE',
        timestamp: Date.now(),
      },
    } as MessageEvent),
    true,
  );
  assert.equal(
    bridge.handleMessage({
      origin: 'https://playcircle.app',
      data: {
        protocol: 'playcircle-bridge',
        version: '1.0.0',
        gameId: GAME_ID,
        type: 'HOST_RESUME',
        timestamp: Date.now(),
      },
    } as MessageEvent),
    true,
  );
  assert.equal(
    bridge.handleMessage({
      origin: 'https://playcircle.app',
      data: {
        protocol: 'playcircle-bridge',
        version: '1.0.0',
        gameId: GAME_ID,
        type: 'HOST_SESSION_REVOKED',
        timestamp: Date.now(),
      },
    } as MessageEvent),
    true,
  );
  assert.equal(paused, 1);
  assert.equal(resumed, 1);
  assert.equal(revoked, 1);

  // Unauthenticated match result report must be rejected
  assert.equal(
    bridge.reportMatchResult({
      matchId: 'm1',
      mode: 'ai',
      winnerSide: 0,
      reason: 'eight_ball_legal',
      sequence: 12,
    }).sent,
    false,
  );

  bridge.dispose();
});

test('createDefaultAllowedOrigins ignores arbitrary document.referrer and honors explicit meta allowlist', async () => {
  const { createDefaultAllowedOrigins } = await import('./hostBridge.ts');
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;
  try {
    (globalThis as Record<string, unknown>).window = {
      location: { origin: 'https://sandbox.playcircle.example' },
    };
    (globalThis as Record<string, unknown>).document = {
      referrer: 'https://evil-referrer.example/page',
      querySelector: (selector: string) => {
        if (selector === 'meta[name="playcircle-host-origins"]') {
          return {
            getAttribute: () => 'https://playcircle.app, *, javascript:alert(1), https://admin.playcircle.app/path',
          };
        }
        return null;
      },
    };
    const origins = createDefaultAllowedOrigins();
    assert.deepEqual(origins, [
      'https://sandbox.playcircle.example',
      'https://playcircle.app',
      'https://admin.playcircle.app',
    ]);
    assert.equal(origins.includes('https://evil-referrer.example'), false);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    if (prevDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      (globalThis as Record<string, unknown>).document = prevDocument;
    }
  }
});
