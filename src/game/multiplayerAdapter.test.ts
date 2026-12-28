import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ActionRateLimiter,
  ShotReplayGuard,
  UnconfiguredMultiplayerAdapter,
  isRoomExpired,
  isValidRoomCode,
} from './multiplayerAdapter.ts';

test('isValidRoomCode enforces 6-char unambiguous alphanumeric room codes', () => {
  assert.equal(isValidRoomCode('AB23CD'), true);
  assert.equal(isValidRoomCode('ab23cd'), true);
  assert.equal(isValidRoomCode('ABCDE'), false); // too short
  assert.equal(isValidRoomCode('AB01IO'), false); // ambiguous chars 0/1/I/O excluded
  assert.equal(isValidRoomCode('AB-234'), false); // punctuation rejected
});

test('isRoomExpired checks room expiry strictly', () => {
  assert.equal(isRoomExpired({ expiresAt: 1000 }, 999), false);
  assert.equal(isRoomExpired({ expiresAt: 1000 }, 1000), true);
  assert.equal(isRoomExpired({ expiresAt: 1000 }, 1500), true);
});

test('ActionRateLimiter enforces sliding window limit and recovers after window expires', () => {
  const rl = new ActionRateLimiter(3, 1000);
  assert.equal(rl.allow('u1', 100), true);
  assert.equal(rl.allow('u1', 200), true);
  assert.equal(rl.allow('u1', 300), true);
  assert.equal(rl.allow('u1', 400), false);
  assert.equal(rl.allow('u2', 400), true); // independent bucket
  assert.equal(rl.allow('u1', 1101), true); // oldest entry expired
});

test('ShotReplayGuard rejects duplicate commandIds and non-monotonic sequences', () => {
  const guard = new ShotReplayGuard();
  assert.equal(guard.validateAndRecord('cmd_1', 1).ok, true);
  assert.equal(guard.validateAndRecord('cmd_1', 2).errorCode, 'REPLAY_DETECTED');
  assert.equal(guard.validateAndRecord('cmd_2', 1).errorCode, 'INVALID_SEQUENCE');
  assert.equal(guard.validateAndRecord('cmd_2', 0).errorCode, 'INVALID_SEQUENCE');
  assert.equal(guard.validateAndRecord('cmd_2', 2).ok, true);
  guard.reset();
  assert.equal(guard.validateAndRecord('cmd_1', 1).ok, true);
});

test('UnconfiguredMultiplayerAdapter fails closed with honest error codes and never fakes online play', async () => {
  const adapter = new UnconfiguredMultiplayerAdapter();
  assert.equal(adapter.isLiveBackendConnected, false);

  const unauth = await adapter.enqueueRandomMatch('');
  assert.equal(unauth.ok, false);
  assert.equal(unauth.errorCode, 'UNAUTHENTICATED');

  const mm = await adapter.enqueueRandomMatch('pc_101');
  assert.equal(mm.ok, false);
  assert.equal(mm.errorCode, 'SERVER_UNAVAILABLE');

  const badRoom = await adapter.joinPrivateRoom('BAD!', 'pc_101', 'Player');
  assert.equal(badRoom.ok, false);
  assert.equal(badRoom.errorCode, 'INVALID_ROOM_CODE');

  const validRoom = await adapter.joinPrivateRoom('AB23CD', 'pc_101', 'Player');
  assert.equal(validRoom.ok, false);
  assert.equal(validRoom.errorCode, 'SERVER_UNAVAILABLE');

  const shot = await adapter.submitShot('m_1', {
    commandId: 'c1',
    sequence: 1,
    playerIndex: 0,
    angle: 0,
    power: 0.5,
    spin: { x: 0, y: 0 },
    timestamp: Date.now(),
  });
  assert.equal(shot.ok, false);
  assert.equal(shot.errorCode, 'SERVER_UNAVAILABLE');

  adapter.disconnect();
});
