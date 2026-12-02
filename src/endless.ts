import {
  DiskStageDefinition,
  LevelTargetSpec,
  TargetKind,
  TargetMovePattern,
} from './levels';
import {
  ARMORED_PALETTE,
  CLASSIC_PALETTE,
  GOLD_PALETTE,
  HAZARD_PALETTE,
  POPUP_PALETTE,
  RESONATOR_PALETTE,
  TEAL_PALETTE,
  TargetPalette,
} from './textures';
import { WindConfig } from './wind';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates an escalating, bounds-verified Endless Mastery wave (infinite shots).
 * Uses a deterministic per-wave seed mixed with the session seed for fresh runs.
 */
export function generateEndlessWave(waveNumber: number, sessionSeed = 1337): DiskStageDefinition {
  const wave = Math.max(1, Math.floor(waveNumber));
  const rand = createSeededRandom(sessionSeed * 31337 + wave * 7919);

  const requiredCount = Math.min(10, 5 + Math.floor((wave - 1) * 0.75));
  const radiusBase = Math.max(0.76, 1.14 - (wave - 1) * 0.045);
  const guideFraction = Math.max(0.2, 0.72 - (wave - 1) * 0.075);

  // Escalating diegetic wind from Wave 2 onward
  let wind: WindConfig | undefined;
  if (wave >= 2) {
    const dir = rand() > 0.5 ? 1 : -1;
    const baseMag = Math.min(3.6, 1.2 + (wave - 2) * 0.42);
    const gustAmp = wave >= 4 ? Math.min(2.2, 0.7 + (wave - 4) * 0.35) : 0;
    wind = {
      baseX: Number((dir * baseMag).toFixed(2)),
      baseZ: wave >= 6 ? Number(((rand() - 0.5) * 1.4).toFixed(2)) : 0,
      gustAmpX: Number(gustAmp.toFixed(2)),
      gustPeriodSec: Math.max(5.5, 8.5 - wave * 0.3),
    };
  }

  const targets: LevelTargetSpec[] = [];
  let armoredCount = 0;

  for (let i = 0; i < requiredCount; i++) {
    // Spread Z cleanly from -16.5 down to -42 so targets never collide
    const zFrac = requiredCount > 1 ? i / (requiredCount - 1) : 0.5;
    const z = Number((-16.5 - zFrac * Math.min(25.5, 16 + wave * 1.6)).toFixed(2));
    const radius = Number(Math.max(0.74, radiusBase - zFrac * 0.1 + (rand() - 0.5) * 0.06).toFixed(2));

    // Pick target kind based on wave tier
    let kind: TargetKind = 'standard';
    let palette: TargetPalette = zFrac > 0.72 ? GOLD_PALETTE : i % 2 === 1 ? TEAL_PALETTE : CLASSIC_PALETTE;
    let points = zFrac > 0.72 ? 375 : i % 2 === 1 ? 200 : 150;

    const roll = rand();
    if (wave >= 2 && i === 1 && roll < 0.75) {
      kind = 'resonator';
      palette = RESONATOR_PALETTE;
      points = 250;
    } else if (wave >= 2 && roll > 0.72 && armoredCount < Math.min(3, Math.floor(wave / 2) + 1)) {
      kind = 'armored';
      palette = ARMORED_PALETTE;
      points = 325;
      armoredCount++;
    } else if (wave >= 3 && roll > 0.45 && roll <= 0.68) {
      kind = 'popup';
      palette = POPUP_PALETTE;
      points = 275;
    }

    // Motion pattern escalates with wave number
    let movePattern: TargetMovePattern = 'none';
    let moveAmplitude = 0;
    let moveAmplitudeY = 0;
    const moveSpeed = Number((1.05 + Math.min(0.85, wave * 0.09) + rand() * 0.3).toFixed(2));
    const movePhase = Number((rand() * Math.PI * 2).toFixed(2));

    if (kind !== 'popup' && (wave >= 2 || i >= 2)) {
      const mRoll = rand();
      if (wave >= 4 && mRoll > 0.78) {
        movePattern = 'orbit';
        moveAmplitude = 2.0 + rand() * 1.1;
        moveAmplitudeY = 1.0 + rand() * 0.45;
      } else if (wave >= 5 && mRoll > 0.62) {
        movePattern = 'figure8';
        moveAmplitude = 2.2 + rand() * 1.0;
        moveAmplitudeY = 1.0 + rand() * 0.35;
      } else if (wave >= 3 && mRoll > 0.48) {
        movePattern = 'z';
        moveAmplitude = 2.2 + rand() * 1.2;
      } else if (mRoll > 0.24) {
        movePattern = 'x';
        moveAmplitude = 2.4 + Math.min(2.2, wave * 0.22);
      } else if (mRoll > 0.1) {
        movePattern = 'y';
        moveAmplitude = 1.1 + rand() * 0.45;
      }
    }

    // Compute strictly safe X and Y bounds inside arena fences (|x| + ampX + r <= 11.2, y in [1.1, 9.0])
    const maxAmpX = movePattern === 'x' || movePattern === 'orbit' || movePattern === 'figure8' ? moveAmplitude : 0;
    const maxAmpY =
      movePattern === 'y'
        ? moveAmplitude
        : movePattern === 'orbit' || movePattern === 'figure8'
          ? moveAmplitudeY
          : 0;

    const maxSafeX = Math.max(1.2, 10.6 - maxAmpX - radius);
    const laneSign = i % 2 === 0 ? -1 : 1;
    const rawX = laneSign * (1.2 + rand() * (maxSafeX - 1.2));
    const x = Number(Math.max(-maxSafeX, Math.min(maxSafeX, rawX)).toFixed(2));

    const minSafeY = Math.max(2.3, 1.15 + maxAmpY + radius);
    const maxSafeY = Math.min(8.6, 9.1 - maxAmpY - radius);
    const y = Number((minSafeY + zFrac * Math.max(0.5, maxSafeY - minSafeY)).toFixed(2));

    const spec: LevelTargetSpec = {
      x,
      y,
      z,
      radius,
      points: points + (wave - 1) * 25,
      palette,
      kind,
      movePattern,
      moveAmplitude: Number(moveAmplitude.toFixed(2)),
      moveAmplitudeY: Number(moveAmplitudeY.toFixed(2)),
      moveSpeed,
      movePhase,
    };

    if (kind === 'popup') {
      spec.popupUpSec = Number(Math.max(2.5, 3.4 - wave * 0.08).toFixed(2));
      spec.popupDownSec = 1.65;
      spec.popupPhase = Number((rand() * 4.0).toFixed(2));
    }

    // Add sliding iron shield on select stationary/popup targets from Wave 4+
    if (wave >= 4 && movePattern === 'none' && kind !== 'resonator' && rand() < 0.28) {
      spec.shield = {
        width: 1.85,
        height: 1.7,
        amplitude: 2.1,
        speed: Number((1.45 + Math.min(0.6, wave * 0.06)).toFixed(2)),
        phase: Number((rand() * Math.PI * 2).toFixed(2)),
      };
    }

    targets.push(spec);
  }

  // Add 1 patrolling Crimson Hazard decoy on Wave 4+ (excluded from required target count)
  if (wave >= 4) {
    targets.push({
      x: 0,
      y: Number((4.4 + (wave % 3) * 0.7).toFixed(2)),
      z: -24.5,
      radius: 0.82,
      points: 0,
      palette: HAZARD_PALETTE,
      kind: 'hazard',
      movePattern: 'x',
      moveAmplitude: 4.8,
      moveSpeed: Number((1.65 + Math.min(0.6, wave * 0.06)).toFixed(2)),
      movePhase: Number((rand() * Math.PI * 2).toFixed(2)),
    });
  }

  const parShots = requiredCount + Math.max(0, armoredCount - 1) + 1;

  return {
    stageType: 'disks',
    level: wave,
    name: `Endless Wave ${wave}`,
    subtitle: wind
      ? `Procedural mastery wave · Wind ${Math.abs(wind.baseX).toFixed(1)} m/s²`
      : 'Procedural mastery wave · Infinite shots',
    parShots,
    parBullseyes: Math.min(3, Math.max(1, Math.floor(wave / 2))),
    guideFraction: Number(guideFraction.toFixed(2)),
    showImpactMarker: wave === 1,
    wind,
    targets,
  };
}
