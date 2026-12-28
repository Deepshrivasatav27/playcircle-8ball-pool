/**
 * 100% procedural Web Audio API sound synthesizer for PlayCircle 8-Ball Pool.
 * Zero external audio files — zero 404 risk.
 */
class PoolAudioEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private musicEnabled = false;
  private volume = 0.72;
  private noiseBuffer: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        this.ctx = new AudioCtx();
        this.buildNoiseBuffer();
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.syncMusicLoop();
  }

  public configure(enabled: boolean, volume: number, musicEnabled?: boolean): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (musicEnabled !== undefined) {
      this.musicEnabled = musicEnabled;
    }
    this.syncMusicLoop();
  }

  private syncMusicLoop(): void {
    if (typeof window === 'undefined') return;
    const shouldRun = this.musicEnabled && this.enabled && this.volume > 0.01 && Boolean(this.ctx);
    if (!shouldRun) {
      if (this.musicTimer !== null) {
        window.clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
      return;
    }
    if (this.musicTimer !== null) return;
    // Subtle warm jazz-club chord bed (Dm9 -> G13 -> Cmaj9 -> A7)
    const chords = [
      [146.83, 220.0, 261.63, 329.63],
      [196.0, 246.94, 293.66, 349.23],
      [130.81, 196.0, 246.94, 293.66],
      [110.0, 164.81, 196.0, 277.18],
    ];
    const playChord = () => {
      const ctx = this.canPlay();
      if (!ctx || !this.musicEnabled) return;
      const now = ctx.currentTime;
      const chord = chords[this.musicStep % chords.length];
      this.musicStep += 1;
      const chordGain = 0.016 * this.volume;
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(520, now);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(chordGain, now + 0.9);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 3.9);
        osc.connect(lp).connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 4.0);
      });
    };
    playChord();
    this.musicTimer = window.setInterval(playChord, 4200);
  }

  public dispose(): void {
    if (typeof window !== 'undefined' && this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private canPlay(): AudioContext | null {
    if (!this.enabled || this.volume <= 0.01 || !this.ctx || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  /** Crisp leather-tip cue strike scaled by shot power */
  public playCueStrike(power: number): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const gainLevel = (0.18 + power * 0.45) * this.volume;

    // Low wooden resonance body
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190 + power * 90, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.085);
    g.gain.setValueAtTime(gainLevel, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    // Crisp leather snap transient
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900 + power * 1400, now);
      filter.Q.setValueAtTime(2.6, now);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(gainLevel * 0.65, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      src.connect(filter).connect(ng).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.035);
    }
  }

  /** Phenolic resin ball-to-ball ceramic clack */
  public playBallCollision(intensity: number): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0.04, Math.min(1, intensity));
    const gainLevel = clamped * 0.46 * this.volume;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    // Two sharp harmonic overtones emulate glossy resin impact
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const g = ctx.createGain();
    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(2350 * pitchJitter, now);
    osc1.frequency.exponentialRampToValueAtTime(1400 * pitchJitter, now + 0.025);
    osc2.frequency.setValueAtTime(4120 * pitchJitter, now);
    osc2.frequency.exponentialRampToValueAtTime(2600 * pitchJitter, now + 0.018);

    g.gain.setValueAtTime(gainLevel, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc1.connect(g);
    osc2.connect(g);
    g.connect(ctx.destination);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.035);
    osc2.stop(now + 0.03);
  }

  /** Rubber K-66 cushion thump */
  public playCushion(intensity: number): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const clamped = Math.max(0.05, Math.min(1, intensity));
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135 + clamped * 45, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    g.gain.setValueAtTime(clamped * 0.28 * this.volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /** Leather pocket drop + rattle */
  public playPocketDrop(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const baseGain = 0.34 * this.volume;

    // Initial rim clunk
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    g.gain.setValueAtTime(baseGain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);

    // Secondary muffled rattle inside net drop basket
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(98, now + 0.11);
    osc2.frequency.exponentialRampToValueAtTime(44, now + 0.26);
    g2.gain.setValueAtTime(baseGain * 0.55, now + 0.11);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc2.connect(g2).connect(ctx.destination);
    osc2.start(now + 0.11);
    osc2.stop(now + 0.3);
  }

  /** Subtle foul tone */
  public playFoul(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.setValueAtTime(145, now + 0.11);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    g.gain.setValueAtTime(0.11 * this.volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(filter).connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  /** Warm brass victory chord */
  public playVictory(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [261.63, 329.63, 392.0, 523.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.08;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12 * this.volume, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.72);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.76);
    });
  }

  public playDefeat(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    [261.63, 233.08, 196.0].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.14;
      osc.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.12 * this.volume, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  public playUiClick(): void {
    const ctx = this.canPlay();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.03);
    g.gain.setValueAtTime(0.06 * this.volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.045);
  }
}

export const poolAudio = new PoolAudioEngine();
