export type HitPrecisionTier = 'deadcenter' | 'bullseye' | 'solid' | 'rim';

const PENTATONIC_HZ = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98] as const;

export class SoundEffects {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private lastBlockImpactMs = 0;

  // Continuous draw-tension sound nodes
  private drawOsc: OscillatorNode | null = null;
  private drawGain: GainNode | null = null;
  private drawPassedMid = false;
  private drawPassedFull = false;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.stopDrawAudio();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          this.ctx = new AudioCtx();
        } catch {
          return null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public updateDrawAudio(chargeFraction: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    if (!this.drawOsc || !this.drawGain) {
      this.drawOsc = ctx.createOscillator();
      this.drawGain = ctx.createGain();
      this.drawOsc.type = 'sine';
      this.drawOsc.frequency.setValueAtTime(115, now);
      this.drawGain.gain.setValueAtTime(0.0001, now);
      this.drawOsc.connect(this.drawGain);
      this.drawGain.connect(ctx.destination);
      this.drawOsc.start(now);
      this.drawPassedMid = false;
      this.drawPassedFull = false;
    }

    const freq = 115 + chargeFraction * 165;
    const vol = 0.014 + chargeFraction * 0.022;
    this.drawOsc.frequency.setTargetAtTime(freq, now, 0.03);
    this.drawGain.gain.setTargetAtTime(vol, now, 0.03);

    // Subtle auditory checkpoints at 50% and 98% draw so players learn Z-charge by ear
    if (!this.drawPassedMid && chargeFraction >= 0.5) {
      this.drawPassedMid = true;
      this.playDrawCheckpoint(440, 0.035);
    }
    if (!this.drawPassedFull && chargeFraction >= 0.98) {
      this.drawPassedFull = true;
      this.playDrawCheckpoint(660, 0.045);
    }
  }

  private playDrawCheckpoint(freq: number, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public stopDrawAudio(): void {
    if (this.drawOsc && this.drawGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.drawGain.gain.cancelScheduledValues(now);
        this.drawGain.gain.setTargetAtTime(0.0001, now, 0.015);
        this.drawOsc.stop(now + 0.06);
      } catch {
        // Ignore already-stopped oscillator
      }
    }
    this.drawOsc = null;
    this.drawGain = null;
    this.drawPassedMid = false;
    this.drawPassedFull = false;
  }

  public playLaunch(chargeFraction: number): void {
    this.stopDrawAudio();
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    // Elastic rubber twang pitch scales with pull tension
    const startFreq = 135 + chargeFraction * 120;
    const endFreq = 58 + chargeFraction * 30;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.16);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16 + chargeFraction * 0.1, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playShatter(tier: HitPrecisionTier, streak: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const isBullseye = tier === 'bullseye' || tier === 'deadcenter';
    const isDeadCenter = tier === 'deadcenter';

    // Crisp noise burst for ceramic/clay shatter
    const duration = isDeadCenter ? 0.3 : 0.25;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const decay = Math.pow(1 - i / sampleCount, 1.8);
      data[i] = (Math.random() * 2 - 1) * decay;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isDeadCenter ? 2500 : isBullseye ? 2150 : 1650, now);
    filter.Q.setValueAtTime(1.1, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.26, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);

    // Pentatonic streak pitch climb
    const noteIdx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, streak - 1));
    const baseNote = PENTATONIC_HZ[noteIdx];

    const chime = ctx.createOscillator();
    const chimeGain = ctx.createGain();
    chime.type = isBullseye ? 'sine' : 'triangle';
    chime.frequency.setValueAtTime(baseNote, now);
    if (isBullseye) {
      chime.frequency.exponentialRampToValueAtTime(baseNote * 1.25, now + 0.16);
    }

    chimeGain.gain.setValueAtTime(isDeadCenter ? 0.2 : isBullseye ? 0.15 : 0.1, now);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + (isDeadCenter ? 0.32 : 0.22));

    chime.connect(chimeGain);
    chimeGain.connect(ctx.destination);
    chime.start(now);
    chime.stop(now + 0.34);

    // Shimmering fifth/octave harmonic layer on Dead Center or hot streaks (5+)
    if (isDeadCenter || streak >= 5) {
      const harm = ctx.createOscillator();
      const harmGain = ctx.createGain();
      harm.type = 'sine';
      harm.frequency.setValueAtTime(baseNote * (isDeadCenter ? 1.5 : 2.0), now + 0.025);
      harmGain.gain.setValueAtTime(0.001, now + 0.025);
      harmGain.gain.linearRampToValueAtTime(0.11, now + 0.045);
      harmGain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      harm.connect(harmGain);
      harmGain.connect(ctx.destination);
      harm.start(now + 0.025);
      harm.stop(now + 0.38);
    }
  }

  public playNearMiss(isRazorClose: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Doppler air-whoosh passing right by the target rim
    const duration = 0.18;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const env = Math.sin((i / sampleCount) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isRazorClose ? 2400 : 1700, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + duration);
    filter.Q.setValueAtTime(2.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(isRazorClose ? 0.2 : 0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    // Subtle rim-tick when razor close ("SO CLOSE!")
    if (isRazorClose) {
      const tick = ctx.createOscillator();
      const tickGain = ctx.createGain();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(1450, now + 0.02);
      tick.frequency.exponentialRampToValueAtTime(920, now + 0.09);
      tickGain.gain.setValueAtTime(0.09, now + 0.02);
      tickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      tick.connect(tickGain);
      tickGain.connect(ctx.destination);
      tick.start(now + 0.02);
      tick.stop(now + 0.11);
    }
  }

  public playBlockImpact(knockedCount: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const nowMs = performance.now();
    if (nowMs - this.lastBlockImpactMs < 85) return;
    this.lastBlockImpactMs = nowMs;

    const now = ctx.currentTime;
    const intensity = Math.min(1, 0.35 + knockedCount * 0.14);

    // Low stone/timber thud
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2 * intensity, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);

    // Brief rubble clatter noise
    const duration = 0.14;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 2.2);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(750 + intensity * 650, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.16 * intensity, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  public playArmorCrack(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Metallic steel CLANG
    for (const [freq, vol, dur] of [
      [390, 0.18, 0.24],
      [812, 0.12, 0.18],
      [1340, 0.08, 0.12],
    ] as const) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.78, now + dur);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }
  }

  public playShieldDeflect(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.16);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playResonatorBlast(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 659.25, 880, 1318.51];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.025);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, now + 0.36);
      gain.gain.setValueAtTime(0.001, now + idx * 0.025);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.025 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.025);
      osc.stop(now + 0.44);
    });
  }

  public playHazardHit(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(185, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.28);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playExplosion(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Deep sub-bass boom
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(115, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    subGain.gain.setValueAtTime(0.32, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.5);

    // Filtered roaring blast noise
    const duration = 0.52;
    const sampleCount = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.45);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1100, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + duration);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.3, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  }

  public playWaveClear(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }
}
