/**
 * PlayCircle Multiplayer Adapter Interface & Local Validation Guards
 *
 * Strictly separates:
 *  - Remote live multiplayer (requires an authenticated PlayCircle backend / WebSocket server).
 *    Never invents API endpoints, never simulates fake human opponents, and fails closed.
 *  - Local validation helpers (room code format, expiry, idempotency, replay guard, rate limiting).
 */

import type { PrivateRoomState, ShotCommand } from './types';

export type MultiplayerErrorCode =
  | 'SERVER_UNAVAILABLE'
  | 'UNAUTHENTICATED'
  | 'OFFLINE'
  | 'DUPLICATE_QUEUE'
  | 'RATE_LIMITED'
  | 'INVALID_ROOM_CODE'
  | 'ROOM_EXPIRED'
  | 'UNAUTHORIZED'
  | 'REPLAY_DETECTED'
  | 'INVALID_SEQUENCE';

export interface MultiplayerResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: MultiplayerErrorCode;
  message?: string;
}

export interface MatchmakingTicket {
  ticketId: string;
  queuedAt: number;
  expiresAt: number;
}

export interface MultiplayerAdapter {
  readonly isLiveBackendConnected: boolean;
  enqueueRandomMatch(playerId: string): Promise<MultiplayerResult<MatchmakingTicket>>;
  cancelQueue(ticketId: string): Promise<MultiplayerResult<void>>;
  createPrivateRoom(hostPlayerId: string, hostName: string): Promise<MultiplayerResult<PrivateRoomState>>;
  joinPrivateRoom(roomCode: string, playerId: string, playerName: string): Promise<MultiplayerResult<PrivateRoomState>>;
  leavePrivateRoom(roomCode: string, playerId: string): Promise<MultiplayerResult<void>>;
  submitShot(matchId: string, command: ShotCommand): Promise<MultiplayerResult<{ accepted: boolean }>>;
  disconnect(): void;
}

const ROOM_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export function isValidRoomCode(code: string): boolean {
  return ROOM_CODE_REGEX.test(code.trim().toUpperCase());
}

export function isRoomExpired(room: Pick<PrivateRoomState, 'expiresAt'>, nowMs = Date.now()): boolean {
  return nowMs >= room.expiresAt;
}

/** Sliding-window action rate limiter protecting backend-facing actions from abuse/spam */
export class ActionRateLimiter {
  private buckets = new Map<string, number[]>();
  private readonly maxActions: number;
  private readonly windowMs: number;

  constructor(maxActions: number, windowMs: number) {
    this.maxActions = Math.max(1, maxActions);
    this.windowMs = Math.max(100, windowMs);
  }

  public allow(key: string, nowMs = Date.now()): boolean {
    const cutoff = nowMs - this.windowMs;
    const prev = this.buckets.get(key) ?? [];
    const fresh = prev.filter((ts) => ts > cutoff);
    if (fresh.length >= this.maxActions) {
      this.buckets.set(key, fresh);
      return false;
    }
    fresh.push(nowMs);
    this.buckets.set(key, fresh);
    return true;
  }

  public reset(key?: string): void {
    if (key) this.buckets.delete(key);
    else this.buckets.clear();
  }
}

/** Replay / duplicate / monotonic-sequence validator for inbound action envelopes */
export class ShotReplayGuard {
  private seenCommandIds = new Set<string>();
  private lastSequence = 0;

  public validateAndRecord(commandId: string, sequence: number): MultiplayerResult<void> {
    if (!commandId || typeof commandId !== 'string' || commandId.length > 96) {
      return { ok: false, errorCode: 'REPLAY_DETECTED', message: 'Invalid command ID.' };
    }
    if (this.seenCommandIds.has(commandId)) {
      return { ok: false, errorCode: 'REPLAY_DETECTED', message: 'Duplicate command ID rejected.' };
    }
    if (!Number.isInteger(sequence) || sequence <= this.lastSequence) {
      return {
        ok: false,
        errorCode: 'INVALID_SEQUENCE',
        message: 'Shot sequence must be strictly increasing.',
      };
    }
    this.seenCommandIds.add(commandId);
    this.lastSequence = sequence;
    // Bound memory usage across long matches
    if (this.seenCommandIds.size > 512) {
      const oldest = this.seenCommandIds.values().next().value;
      if (oldest) this.seenCommandIds.delete(oldest);
    }
    return { ok: true };
  }

  public reset(): void {
    this.seenCommandIds.clear();
    this.lastSequence = 0;
  }
}

/**
 * Default fail-closed adapter used when no live PlayCircle backend server is configured.
 * Explicitly returns SERVER_UNAVAILABLE — never fabricates remote players or online results.
 */
export class UnconfiguredMultiplayerAdapter implements MultiplayerAdapter {
  public readonly isLiveBackendConnected = false;
  private activeQueueTicket: string | null = null;
  private rateLimiter = new ActionRateLimiter(8, 10_000);

  private checkOnlineAndRateLimit(key: string): MultiplayerResult<never> | null {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        ok: false,
        errorCode: 'OFFLINE',
        message: 'Device is offline. Online play requires an active internet connection.',
      };
    }
    if (!this.rateLimiter.allow(key)) {
      return {
        ok: false,
        errorCode: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a moment and retry.',
      };
    }
    return null;
  }

  public async enqueueRandomMatch(playerId: string): Promise<MultiplayerResult<MatchmakingTicket>> {
    if (!playerId || !playerId.trim()) {
      return { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Verified player identity required.' };
    }
    const guard = this.checkOnlineAndRateLimit(`queue:${playerId}`);
    if (guard) return guard;
    if (this.activeQueueTicket !== null) {
      return {
        ok: false,
        errorCode: 'DUPLICATE_QUEUE',
        message: 'Already waiting in matchmaking queue.',
      };
    }
    return {
      ok: false,
      errorCode: 'SERVER_UNAVAILABLE',
      message: 'Live PlayCircle matchmaking server is not connected in this standalone build.',
    };
  }

  public async cancelQueue(ticketId: string): Promise<MultiplayerResult<void>> {
    if (this.activeQueueTicket === ticketId) {
      this.activeQueueTicket = null;
    }
    return { ok: true };
  }

  public async createPrivateRoom(
    hostPlayerId: string,
    _hostName: string,
  ): Promise<MultiplayerResult<PrivateRoomState>> {
    if (!hostPlayerId || !hostPlayerId.trim()) {
      return { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Verified player identity required.' };
    }
    const guard = this.checkOnlineAndRateLimit(`room_create:${hostPlayerId}`);
    if (guard) return guard;
    return {
      ok: false,
      errorCode: 'SERVER_UNAVAILABLE',
      message: 'Remote private rooms require a connected PlayCircle multiplayer backend.',
    };
  }

  public async joinPrivateRoom(
    roomCode: string,
    playerId: string,
    _playerName: string,
  ): Promise<MultiplayerResult<PrivateRoomState>> {
    if (!playerId || !playerId.trim()) {
      return { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Verified player identity required.' };
    }
    if (!isValidRoomCode(roomCode)) {
      return {
        ok: false,
        errorCode: 'INVALID_ROOM_CODE',
        message: 'Room code must be 6 uppercase letters/digits (excluding I, O, 0, 1).',
      };
    }
    const guard = this.checkOnlineAndRateLimit(`room_join:${playerId}`);
    if (guard) return guard;
    return {
      ok: false,
      errorCode: 'SERVER_UNAVAILABLE',
      message: 'Remote private rooms require a connected PlayCircle multiplayer backend.',
    };
  }

  public async leavePrivateRoom(
    _roomCode: string,
    _playerId: string,
  ): Promise<MultiplayerResult<void>> {
    return { ok: true };
  }

  public async submitShot(
    _matchId: string,
    _command: ShotCommand,
  ): Promise<MultiplayerResult<{ accepted: boolean }>> {
    return {
      ok: false,
      errorCode: 'SERVER_UNAVAILABLE',
      message: 'Authoritative online shot submission requires a connected PlayCircle game server.',
    };
  }

  public disconnect(): void {
    this.activeQueueTicket = null;
    this.rateLimiter.reset();
  }
}
