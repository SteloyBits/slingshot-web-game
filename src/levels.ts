import {
  CLASSIC_PALETTE,
  GOLD_PALETTE,
  TEAL_PALETTE,
  TargetPalette,
} from './textures';

export interface LevelTargetSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  points: number;
  palette: TargetPalette;
  moveAxis?: 'none' | 'x' | 'y';
  moveAmplitude?: number;
  moveSpeed?: number;
  movePhase?: number;
}

export interface LevelDefinition {
  level: number;
  name: string;
  subtitle: string;
  parShots: number;
  parBullseyes: number;
  targets: LevelTargetSpec[];
}

export interface BossStageMeta {
  level: number;
  name: string;
  subtitle: string;
  parShots: number;
  twoStarShots: number;
}

export const BOSS_STAGE_META: BossStageMeta = {
  level: 4,
  name: 'Celestial Cantilever Pagoda',
  subtitle: 'Topple 65% of the 90-block pagoda (≤ 3 shots for ★★★)',
  parShots: 3,
  twoStarShots: 5,
};

export const LEVELS: readonly LevelDefinition[] = [
  {
    level: 1,
    name: 'Warm-Up Range',
    subtitle: 'Five stationary targets in an open staggered chevron',
    parShots: 5,
    parBullseyes: 1,
    targets: [
      {
        x: -5.2,
        y: 2.8,
        z: -15.5,
        radius: 1.4,
        points: 100,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 5.2,
        y: 3.1,
        z: -17.5,
        radius: 1.38,
        points: 100,
        palette: CLASSIC_PALETTE,
      },
      {
        x: -2.8,
        y: 4.1,
        z: -21.0,
        radius: 1.32,
        points: 125,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 2.9,
        y: 4.5,
        z: -23.5,
        radius: 1.28,
        points: 150,
        palette: TEAL_PALETTE,
      },
      {
        x: 0.0,
        y: 5.5,
        z: -27.5,
        radius: 1.2,
        points: 250,
        palette: GOLD_PALETTE,
      },
    ],
  },
  {
    level: 2,
    name: 'Crosswind Corridor',
    subtitle: 'Gliding lanes, bobbing flanks, and elevated gold targets',
    parShots: 8,
    parBullseyes: 2,
    targets: [
      {
        x: -6.4,
        y: 2.7,
        z: -16.5,
        radius: 1.2,
        points: 100,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 6.4,
        y: 3.1,
        z: -18.5,
        radius: 1.18,
        points: 100,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 0.0,
        y: 3.9,
        z: -21.5,
        radius: 1.15,
        points: 175,
        palette: TEAL_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 3.8,
        moveSpeed: 1.15,
        movePhase: 0,
      },
      {
        x: -5.4,
        y: 4.5,
        z: -24.5,
        radius: 1.12,
        points: 175,
        palette: CLASSIC_PALETTE,
        moveAxis: 'y',
        moveAmplitude: 1.4,
        moveSpeed: 1.35,
        movePhase: 0.8,
      },
      {
        x: 5.4,
        y: 4.9,
        z: -27.5,
        radius: 1.08,
        points: 200,
        palette: TEAL_PALETTE,
        moveAxis: 'y',
        moveAmplitude: 1.5,
        moveSpeed: 1.45,
        movePhase: Math.PI,
      },
      {
        x: -3.6,
        y: 6.3,
        z: -31.0,
        radius: 1.04,
        points: 275,
        palette: GOLD_PALETTE,
      },
      {
        x: 1.2,
        y: 6.7,
        z: -34.0,
        radius: 1.0,
        points: 325,
        palette: GOLD_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 4.2,
        moveSpeed: 1.35,
        movePhase: Math.PI * 0.6,
      },
    ],
  },
  {
    level: 3,
    name: "Master's Gauntlet",
    subtitle: 'Opposing cross-sweeps, dual elevators, and long-range gold',
    parShots: 10,
    parBullseyes: 2,
    targets: [
      {
        x: -7.2,
        y: 2.6,
        z: -16.0,
        radius: 1.05,
        points: 125,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 7.2,
        y: 2.9,
        z: -18.2,
        radius: 1.02,
        points: 125,
        palette: CLASSIC_PALETTE,
      },
      {
        x: 0.0,
        y: 3.6,
        z: -21.0,
        radius: 1.0,
        points: 200,
        palette: TEAL_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 5.2,
        moveSpeed: 1.55,
        movePhase: 0,
      },
      {
        x: 0.0,
        y: 5.0,
        z: -23.5,
        radius: 0.98,
        points: 200,
        palette: CLASSIC_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 5.6,
        moveSpeed: 1.55,
        movePhase: Math.PI,
      },
      {
        x: -7.6,
        y: 4.8,
        z: -26.5,
        radius: 0.96,
        points: 225,
        palette: TEAL_PALETTE,
        moveAxis: 'y',
        moveAmplitude: 2.2,
        moveSpeed: 1.65,
        movePhase: 0.4,
      },
      {
        x: 7.6,
        y: 5.0,
        z: -29.0,
        radius: 0.94,
        points: 225,
        palette: TEAL_PALETTE,
        moveAxis: 'y',
        moveAmplitude: 2.2,
        moveSpeed: 1.65,
        movePhase: 0.4 + Math.PI,
      },
      {
        x: -4.2,
        y: 5.8,
        z: -33.0,
        radius: 0.9,
        points: 350,
        palette: GOLD_PALETTE,
        moveAxis: 'y',
        moveAmplitude: 1.8,
        moveSpeed: 1.75,
        movePhase: 1.1,
      },
      {
        x: 2.4,
        y: 6.4,
        z: -36.0,
        radius: 0.88,
        points: 400,
        palette: GOLD_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 5.2,
        moveSpeed: 1.7,
        movePhase: 2.2,
      },
      {
        x: 0.0,
        y: 7.2,
        z: -39.0,
        radius: 0.84,
        points: 500,
        palette: GOLD_PALETTE,
        moveAxis: 'x',
        moveAmplitude: 6.2,
        moveSpeed: 1.85,
        movePhase: 0.5,
      },
    ],
  },
];

export const TOTAL_LEVELS: number = LEVELS.length;

export function getLevelDefinition(levelNumber: number): LevelDefinition {
  if (Number.isNaN(levelNumber)) {
    return LEVELS[0];
  }
  const clampedLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(levelNumber)));
  return LEVELS[clampedLevel - 1];
}
