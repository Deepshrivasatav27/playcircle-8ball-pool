/**
 * PlayCircle Host Integration Bridge Adapter (v1.0.0)
 *
 * Implements a strict, origin-validated, fail-closed postMessage bridge between
 * PlayCircle 8-Ball Pool (inside PlayCircle's isolated HTML5_SANDBOX iframe)
 * and the PlayCircle host window.
 *
 * - Never sends wildcard (`*`) messages when a trusted host origin is known.
 * - Never accepts unverified origins, arbitrary commands, or malformed payloads.
 * - Never trusts client-supplied player IDs or forged match outcomes.
 * - Gracefully falls back to standalone browser mode when no host responds.
 */

export const GAME_ID = 'playcircle-8ball-pool';
export const GAME_VERSION = '1.3.0';
export const HOST_BRIDGE_PROTOCOL_VERSION = '1.0.0';
export const MIN_HOST_BRIDGE_VERSION = '1.0.0';

export type HostAuthState = 'standalone' | 'pending' | 'authenticated' | 'unauthenticated';

export interface HostPlayerIdentity {
  playerId: string;
  displayName: string;
  avatarUrl?: string;
  rating: number;
  verifiedByHost: boolean;
}

export interface HostFriendEntry {
  playerId: string;
  displayName: string;
  status: 'online' | 'in_match' | 'idle';
  rating?: number;
}

export interface HostInitPayload {
  hostVersion: string;
  authState: Exclude<HostAuthState, 'standalone' | 'pending'>;
  player?: HostPlayerIdentity;
  locale?: 'en' | 'hi';
  allowedCapabilities?: string[];
  serverTimeMs?: number;
}

export interface HostBridgeEnvelope<T = unknown> {
  protocol: 'playcircle-bridge';
  version: string;
  gameId: string;
  type: string;
  requestId?: string;
  timestamp: number;
  payload?: T;
}

export interface HostBridgeCallbacks {
  onPause?: () => void;
  onResume?: () => void;
  onAuthChange?: (state: HostAuthState, player: HostPlayerIdentity | null) => void;
  onHostError?: (code: string, message: string) => void;
  onSessionRevoked?: () => void;
}

export interface HostBridgeState {
  connected: boolean;
  mode: 'standalone' | 'host_sandbox';
  authState: HostAuthState;
  hostOrigin: string | null;
  hostVersion: string | null;
  player: HostPlayerIdentity | null;
  serverOffsetMs: number;
  allowedCapabilities: string[];
}

const MAX_PAYLOAD_BYTES = 16_384;

function isSafeHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isAllowedHostOrigin(origin: string, allowlist: readonly string[]): boolean {
  if (!origin || origin === 'null' || origin === '*') return false;
  let parsedOrigin: string;
  try {
    const url = new URL(origin);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    parsedOrigin = url.origin;
  } catch {
    return false;
  }
  return allowlist.some((allowed) => {
    if (!allowed || allowed === '*') return false;
    try {
      return new URL(allowed).origin === parsedOrigin;
    } catch {
      return false;
    }
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizeString(value: unknown, maxLen = 128): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

export function parseHostEnvelope(data: unknown): HostBridgeEnvelope | null {
  if (!isPlainObject(data)) return null;
  if (data.protocol !== 'playcircle-bridge') return null;
  if (typeof data.version !== 'string' || !data.version) return null;
  if (typeof data.type !== 'string' || !data.type) return null;
  if (data.gameId !== GAME_ID) return null;
  if (typeof data.timestamp !== 'number' || !Number.isFinite(data.timestamp)) return null;

  try {
    const serialized = JSON.stringify(data);
    if (serialized.length > MAX_PAYLOAD_BYTES) return null;
  } catch {
    return null;
  }

  return {
    protocol: 'playcircle-bridge',
    version: data.version,
    gameId: String(data.gameId),
    type: data.type,
    requestId: typeof data.requestId === 'string' ? data.requestId.slice(0, 64) : undefined,
    timestamp: data.timestamp,
    payload: data.payload,
  };
}

export function validateHostPlayer(raw: unknown): HostPlayerIdentity | null {
  if (!isPlainObject(raw)) return null;
  const playerId = sanitizeString(raw.playerId, 64);
  const displayName = sanitizeString(raw.displayName, 48);
  if (!playerId || !displayName) return null;
  const rating =
    typeof raw.rating === 'number' && Number.isFinite(raw.rating)
      ? Math.max(0, Math.min(5000, Math.round(raw.rating)))
      : 1250;
  const avatarUrl = isSafeHttpsUrl(raw.avatarUrl) ? raw.avatarUrl : undefined;
  return {
    playerId,
    displayName,
    avatarUrl,
    rating,
    // Client-side validation never escalates unverified claims to verified status.
    verifiedByHost: raw.verifiedByHost === true,
  };
}

const ALLOWED_INBOUND_HOST_TYPES = new Set([
  'HOST_INIT_ACK',
  'HOST_PAUSE',
  'HOST_RESUME',
  'HOST_AUTH_UPDATED',
  'HOST_SESSION_REVOKED',
  'HOST_ERROR',
]);

export function createDefaultAllowedOrigins(): string[] {
  const list: string[] = [];
  if (typeof window !== 'undefined') {
    try {
      if (window.location.origin && window.location.origin !== 'null') {
        list.push(window.location.origin);
      }
      if (typeof document !== 'undefined') {
        const meta = document.querySelector('meta[name="playcircle-host-origins"]');
        const raw = meta?.getAttribute('content') ?? '';
        for (const entry of raw.split(',')) {
          const trimmed = entry.trim();
          if (!trimmed || trimmed === '*') continue;
          try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
              list.push(parsed.origin);
            }
          } catch {
            // ignore malformed meta origin entry
          }
        }
      }
    } catch {
      // ignore invalid origin metadata
    }
  }
  return Array.from(new Set(list));
}

export class PlayCircleHostBridge {
  private allowedOrigins: string[];
  private callbacks: HostBridgeCallbacks;
  private listener: ((event: MessageEvent) => void) | null = null;
  private state: HostBridgeState = {
    connected: false,
    mode: 'standalone',
    authState: 'standalone',
    hostOrigin: null,
    hostVersion: null,
    player: null,
    serverOffsetMs: 0,
    allowedCapabilities: [],
  };

  constructor(options?: { allowedOrigins?: string[]; callbacks?: HostBridgeCallbacks }) {
    this.allowedOrigins = options?.allowedOrigins ?? createDefaultAllowedOrigins();
    this.callbacks = options?.callbacks ?? {};
  }

  public getState(): Readonly<HostBridgeState> {
    return {
      ...this.state,
      player: this.state.player ? { ...this.state.player } : null,
      allowedCapabilities: [...this.state.allowedCapabilities],
    };
  }

  public start(): void {
    if (typeof window === 'undefined' || this.listener) return;
    this.listener = (event: MessageEvent) => this.handleMessage(event);
    window.addEventListener('message', this.listener);

    // Announce readiness ONLY when embedded in a parent frame and an explicit target origin is known
    const isEmbedded = window.parent && window.parent !== window;
    if (isEmbedded && this.allowedOrigins.length > 0) {
      const targetOrigin = this.allowedOrigins[0];
      if (isAllowedHostOrigin(targetOrigin, this.allowedOrigins)) {
        this.state.authState = 'pending';
        this.postToHost(targetOrigin, 'GAME_READY', {
          gameId: GAME_ID,
          gameVersion: GAME_VERSION,
          bridgeVersion: HOST_BRIDGE_PROTOCOL_VERSION,
          minHostBridgeVersion: MIN_HOST_BRIDGE_VERSION,
          capabilities: ['landscape', 'portrait', 'local_2p', 'ai_5_levels'],
        });
      }
    }
  }

  public handleMessage(event: MessageEvent): boolean {
    if (!isAllowedHostOrigin(event.origin, this.allowedOrigins)) {
      return false;
    }
    if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
      if (event.source !== window.parent) return false;
    }

    const envelope = parseHostEnvelope(event.data);
    if (!envelope || !ALLOWED_INBOUND_HOST_TYPES.has(envelope.type)) {
      return false;
    }

    switch (envelope.type) {
      case 'HOST_INIT_ACK': {
        if (!isPlainObject(envelope.payload)) return false;
        const p = envelope.payload as unknown as Partial<HostInitPayload>;
        const hostVersion = sanitizeString(p.hostVersion, 32);
        if (!hostVersion) return false;

        const player = p.authState === 'authenticated' ? validateHostPlayer(p.player) : null;
        const authState: HostAuthState =
          p.authState === 'authenticated' && player && player.verifiedByHost
            ? 'authenticated'
            : 'unauthenticated';
        const serverOffsetMs =
          typeof p.serverTimeMs === 'number' && Number.isFinite(p.serverTimeMs)
            ? p.serverTimeMs - Date.now()
            : 0;
        const allowedCapabilities = Array.isArray(p.allowedCapabilities)
          ? p.allowedCapabilities.filter((c): c is string => typeof c === 'string' && c.length <= 48)
          : [];

        this.state = {
          connected: true,
          mode: 'host_sandbox',
          authState,
          hostOrigin: event.origin,
          hostVersion,
          player: authState === 'authenticated' ? player : null,
          serverOffsetMs,
          allowedCapabilities,
        };
        this.callbacks.onAuthChange?.(this.state.authState, this.state.player);
        return true;
      }

      case 'HOST_PAUSE': {
        if (!this.state.connected) return false;
        this.callbacks.onPause?.();
        return true;
      }

      case 'HOST_RESUME': {
        if (!this.state.connected) return false;
        this.callbacks.onResume?.();
        return true;
      }

      case 'HOST_AUTH_UPDATED': {
        if (!this.state.connected || !isPlainObject(envelope.payload)) return false;
        const nextPlayer = validateHostPlayer(envelope.payload.player);
        if (envelope.payload.authState === 'authenticated' && nextPlayer?.verifiedByHost) {
          this.state.authState = 'authenticated';
          this.state.player = nextPlayer;
        } else {
          this.state.authState = 'unauthenticated';
          this.state.player = null;
        }
        this.callbacks.onAuthChange?.(this.state.authState, this.state.player);
        return true;
      }

      case 'HOST_SESSION_REVOKED': {
        if (!this.state.connected) return false;
        this.state.authState = 'unauthenticated';
        this.state.player = null;
        this.callbacks.onSessionRevoked?.();
        return true;
      }

      case 'HOST_ERROR': {
        if (!isPlainObject(envelope.payload)) return false;
        const code = sanitizeString(envelope.payload.code, 48) ?? 'HOST_ERROR';
        const message = sanitizeString(envelope.payload.message, 200) ?? 'Host reported an error.';
        this.callbacks.onHostError?.(code, message);
        return true;
      }

      default:
        return false;
    }
  }

  private postToHost(targetOrigin: string, type: string, payload?: unknown): boolean {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) {
      return false;
    }
    if (!isAllowedHostOrigin(targetOrigin, this.allowedOrigins)) {
      return false;
    }
    const envelope: HostBridgeEnvelope = {
      protocol: 'playcircle-bridge',
      version: HOST_BRIDGE_PROTOCOL_VERSION,
      gameId: GAME_ID,
      type,
      timestamp: Date.now(),
      payload,
    };
    try {
      window.parent.postMessage(envelope, targetOrigin);
      return true;
    } catch {
      return false;
    }
  }

  public reportVersion(): { gameId: string; version: string; bridgeVersion: string } {
    return {
      gameId: GAME_ID,
      version: GAME_VERSION,
      bridgeVersion: HOST_BRIDGE_PROTOCOL_VERSION,
    };
  }

  public reportError(code: string, message: string): boolean {
    if (!this.state.connected || !this.state.hostOrigin) return false;
    return this.postToHost(this.state.hostOrigin, 'GAME_ERROR', {
      code: code.slice(0, 48),
      message: message.slice(0, 240),
    });
  }

  public reportMatchResult(summary: {
    matchId: string;
    mode: string;
    winnerSide: 0 | 1 | null;
    reason: string;
    sequence: number;
  }): { sent: boolean; reason: string } {
    if (!this.state.connected || !this.state.hostOrigin) {
      return { sent: false, reason: 'STANDALONE_MODE' };
    }
    if (this.state.authState !== 'authenticated') {
      return { sent: false, reason: 'UNAUTHENTICATED' };
    }
    // Client only reports an informational summary; PlayCircle server remains authoritative.
    const sent = this.postToHost(this.state.hostOrigin, 'GAME_MATCH_EVENT', {
      matchId: summary.matchId.slice(0, 64),
      mode: summary.mode.slice(0, 24),
      winnerSide: summary.winnerSide,
      reason: summary.reason.slice(0, 48),
      sequence: summary.sequence,
      clientAttested: false,
    });
    return { sent, reason: sent ? 'REPORTED' : 'POST_FAILED' };
  }

  public requestExitToPlayCircle(): boolean {
    if (!this.state.connected || !this.state.hostOrigin) return false;
    return this.postToHost(this.state.hostOrigin, 'GAME_EXIT_REQUEST', {
      gameId: GAME_ID,
      reason: 'user_exit',
    });
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && this.listener) {
      window.removeEventListener('message', this.listener);
    }
    this.listener = null;
  }
}
