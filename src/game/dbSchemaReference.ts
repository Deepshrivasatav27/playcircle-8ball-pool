/**
 * Reference Supabase PostgreSQL migration blueprint for integrating PlayCircle 8-Ball Pool
 * into the existing PlayCircle backend ecosystem (never executed client-side; zero secrets).
 */
export const SUPABASE_MIGRATION_BLUEPRINT = `-- Migration: 20261227_playcircle_8ball_pool.sql
-- Preserves existing Supabase Auth, Player IDs, 40 games catalog, RLS & 20/5/75 split.

CREATE TABLE IF NOT EXISTS pool_game_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_slug TEXT UNIQUE NOT NULL DEFAULT 'playcircle-8ball-pool',
  enabled BOOLEAN NOT NULL DEFAULT true,
  maintenance_mode BOOLEAN NOT NULL DEFAULT false,
  physics_version TEXT NOT NULL DEFAULT '1.2.0',
  rules_json JSONB NOT NULL DEFAULT '{"requireBreakRailCount":4,"requireCushionAfterContact":true}',
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pool_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mode TEXT NOT NULL CHECK (mode IN ('quick_match','private_room','tournament')),
  status TEXT NOT NULL CHECK (status IN ('waiting','active','completed','forfeited','cancelled')),
  physics_version TEXT NOT NULL,
  sequence_num INT NOT NULL DEFAULT 0,
  current_player_id UUID REFERENCES auth.users(id),
  winner_id UUID REFERENCES auth.users(id),
  win_reason TEXT,
  authoritative_state JSONB NOT NULL,
  room_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS pool_shot_commands (
  command_id UUID PRIMARY KEY, -- Idempotency key
  match_id UUID NOT NULL REFERENCES pool_matches(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES auth.users(id),
  sequence_num INT NOT NULL,
  angle DOUBLE PRECISION NOT NULL CHECK (isfinite(angle)),
  power DOUBLE PRECISION NOT NULL CHECK (power BETWEEN 0.05 AND 1.0),
  spin_x DOUBLE PRECISION NOT NULL CHECK (spin_x BETWEEN -1.0 AND 1.0),
  spin_y DOUBLE PRECISION NOT NULL CHECK (spin_y BETWEEN -1.0 AND 1.0),
  validated_by_server BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, sequence_num)
);

CREATE TABLE IF NOT EXISTS pool_player_statistics (
  player_id UUID PRIMARY KEY REFERENCES auth.users(id),
  real_matches INT NOT NULL DEFAULT 0,
  real_wins INT NOT NULL DEFAULT 0,
  real_losses INT NOT NULL DEFAULT 0,
  best_streak INT NOT NULL DEFAULT 0,
  skill_rating INT NOT NULL DEFAULT 1250,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- AI statistics strictly isolated from human rankings & 20%/5%/75% revenue settlement
CREATE TABLE IF NOT EXISTS pool_ai_statistics (
  player_id UUID NOT NULL REFERENCES auth.users(id),
  difficulty TEXT NOT NULL CHECK (difficulty IN ('beginner','easy','medium','hard','expert')),
  played INT NOT NULL DEFAULT 0,
  wins INT NOT NULL DEFAULT 0,
  PRIMARY KEY (player_id, difficulty)
);

CREATE TABLE IF NOT EXISTS pool_match_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID REFERENCES pool_matches(id),
  actor_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS Policies (enforced server-side; no client writes to winners, scores, or coins)
ALTER TABLE pool_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE pool_shot_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE pool_player_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE pool_ai_statistics ENABLE ROW LEVEL SECURITY;
ALTER TABLE pool_match_audit_logs ENABLE ROW LEVEL SECURITY;
`;

export interface ReadinessRow {
  module: string;
  status: 'COMPLETE AND VERIFIED' | 'SIMULATED' | 'BLOCKED' | 'IMPLEMENTED BUT NOT LIVE-VERIFIED';
  note: string;
}

export const READINESS_MATRIX: ReadinessRow[] = [
  { module: '3D Table, 16 Balls & Cue', status: 'COMPLETE AND VERIFIED', note: 'Three.js PBR models, RoomEnvironment, procedural CanvasTextures.' },
  { module: 'Deterministic 240Hz Physics', status: 'COMPLETE AND VERIFIED', note: 'Collisions, follow/draw spin, English rail kick, pockets. 16 unit tests pass.' },
  { module: 'American 8-Ball Rules', status: 'COMPLETE AND VERIFIED', note: 'Break, open table, fouls, scratch, ball-in-hand, legal/illegal 8-ball.' },
  { module: '5 AI Difficulty Levels', status: 'COMPLETE AND VERIFIED', note: 'Beginner to Expert with lookahead simulation & offline play.' },
  { module: 'Dual Cameras (3D & Top-Down)', status: 'COMPLETE AND VERIFIED', note: 'Smooth damping switch, orbit, zoom, pendant auto-fade in overhead.' },
  { module: 'Web Audio Procedural SFX', status: 'COMPLETE AND VERIFIED', note: 'Cue strike, resin clicks, rail thumps, pocket drop, win/foul stings.' },
  { module: 'Local 2-Player Mode', status: 'COMPLETE AND VERIFIED', note: 'Full pass-and-play turn flow on one device.' },
  { module: 'Localization (EN / HI)', status: 'COMPLETE AND VERIFIED', note: 'Live switch across title, HUD, pause, victory, and lobby.' },
  { module: 'Random Matchmaking Queue', status: 'SIMULATED', note: 'Local demo adapter. Needs live PlayCircle backend WebSocket server.' },
  { module: 'Friends & Private Rooms', status: 'SIMULATED', note: 'Room code/invite UI wired locally. Needs existing PlayCircle Friends API.' },
  { module: 'Supabase Auth & RLS / Firebase Chat', status: 'BLOCKED', note: 'No existing PlayCircle repository or credentials present in this workspace.' },
  { module: 'Godot 4.x / Android Kotlin / Windows .exe', status: 'BLOCKED', note: 'Web React+Vite workspace only; Godot/Android SDK toolchains unavailable.' },
];
