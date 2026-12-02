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

export type TargetKind = 'standard' | 'armored' | 'resonator' | 'popup' | 'hazard';
export type TargetMovePattern = 'none' | 'x' | 'y' | 'z' | 'orbit' | 'figure8';
export type BossTowerId = 'watchtower' | 'pagoda';

export interface TargetShieldSpec {
  width: number;
  height: number;
  amplitude: number;
  speed: number;
  phase?: number;
  zOffset?: number;
}

export interface LevelTargetSpec {
  x: number;
  y: number;
  z: number;
  radius: number;
  points: number;
  palette: TargetPalette;
  kind?: TargetKind;
  moveAxis?: 'none' | 'x' | 'y';
  movePattern?: TargetMovePattern;
  moveAmplitude?: number;
  moveAmplitudeY?: number;
  moveSpeed?: number;
  movePhase?: number;
  popupUpSec?: number;
  popupDownSec?: number;
  popupPhase?: number;
  shield?: TargetShieldSpec;
}

export interface DiskStageDefinition {
  stageType: 'disks';
  level: number;
  name: string;
  subtitle: string;
  parShots: number;
  parBullseyes: number;
  guideFraction: number;
  showImpactMarker: boolean;
  wind?: WindConfig;
  targets: LevelTargetSpec[];
}

export interface BossStageDefinition {
  stageType: 'boss';
  level: number;
  bossId: BossTowerId;
  bossLabel: string;
  name: string;
  subtitle: string;
  parShots: number;
  twoStarShots: number;
  guideFraction: number;
  showImpactMarker: boolean;
  wind?: WindConfig;
}

export type CampaignStageDefinition = DiskStageDefinition | BossStageDefinition;

// Backwards-compatible alias for disk level specs
export type LevelDefinition = DiskStageDefinition;

export const CAMPAIGN_STAGES: readonly CampaignStageDefinition[] = [
  // Stage 1: Onboarding — full 100% guide, stationary chevron
  {
    stageType: 'disks',
    level: 1,
    name: 'Warm-Up Range',
    subtitle: 'Five stationary targets in an open staggered chevron',
    parShots: 5,
    parBullseyes: 1,
    guideFraction: 1.0,
    showImpactMarker: true,
    targets: [
      { x: -5.2, y: 2.8, z: -15.5, radius: 1.4, points: 100, palette: CLASSIC_PALETTE },
      { x: 5.2, y: 3.1, z: -17.5, radius: 1.38, points: 100, palette: CLASSIC_PALETTE },
      { x: -2.8, y: 4.1, z: -21.0, radius: 1.32, points: 125, palette: CLASSIC_PALETTE },
      { x: 2.9, y: 4.5, z: -23.5, radius: 1.28, points: 150, palette: TEAL_PALETTE },
      { x: 0.0, y: 5.5, z: -27.5, radius: 1.2, points: 250, palette: GOLD_PALETTE },
    ],
  },

  // Stage 2: 1D Linear Motion — full guide while learning lead timing
  {
    stageType: 'disks',
    level: 2,
    name: 'Gliding Lanes',
    subtitle: 'Gliding lanes, bobbing flanks, and elevated gold targets',
    parShots: 8,
    parBullseyes: 2,
    guideFraction: 1.0,
    showImpactMarker: true,
    targets: [
      { x: -6.4, y: 2.7, z: -16.5, radius: 1.2, points: 100, palette: CLASSIC_PALETTE },
      { x: 6.4, y: 3.1, z: -18.5, radius: 1.18, points: 100, palette: CLASSIC_PALETTE },
      {
        x: 0.0,
        y: 3.9,
        z: -21.5,
        radius: 1.15,
        points: 175,
        palette: TEAL_PALETTE,
        movePattern: 'x',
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
        movePattern: 'y',
        moveAmplitude: 1.4,
        moveSpeed: 1.35,
        movePhase: 0.8,
      },
      {
        x: 5.5,
        y: 4.9,
        z: -27.5,
        radius: 1.1,
        points: 200,
        palette: TEAL_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.5,
        moveSpeed: 1.45,
        movePhase: 2.7,
      },
      { x: -2.2, y: 5.8, z: -30.5, radius: 1.06, points: 250, palette: GOLD_PALETTE },
      {
        x: 1.2,
        y: 6.7,
        z: -34.0,
        radius: 1.0,
        points: 325,
        palette: GOLD_PALETTE,
        movePattern: 'x',
        moveAmplitude: 4.2,
        moveSpeed: 1.35,
        movePhase: Math.PI * 0.6,
      },
    ],
  },

  // Stage 3: Guide Weaning (65%, no impact ring) + Depth-pulsing Z-target
  {
    stageType: 'disks',
    level: 3,
    name: 'Depth Perception',
    subtitle: 'Shortened guide, opposing cross-sweeps, and depth-pulsing target',
    parShots: 9,
    parBullseyes: 2,
    guideFraction: 0.65,
    showImpactMarker: false,
    targets: [
      { x: -6.8, y: 2.6, z: -16.0, radius: 1.08, points: 125, palette: CLASSIC_PALETTE },
      { x: 6.8, y: 3.0, z: -18.2, radius: 1.05, points: 125, palette: CLASSIC_PALETTE },
      {
        x: 0.0,
        y: 3.6,
        z: -21.5,
        radius: 1.04,
        points: 225,
        palette: TEAL_PALETTE,
        movePattern: 'z',
        moveAmplitude: 3.6,
        moveSpeed: 1.25,
        movePhase: 0,
      },
      {
        x: 0.0,
        y: 4.6,
        z: -25.0,
        radius: 1.0,
        points: 200,
        palette: CLASSIC_PALETTE,
        movePattern: 'x',
        moveAmplitude: 4.6,
        moveSpeed: 1.45,
        movePhase: 0.5,
      },
      {
        x: -6.2,
        y: 4.9,
        z: -28.0,
        radius: 0.98,
        points: 225,
        palette: TEAL_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.5,
        moveSpeed: 1.6,
        movePhase: 1.1,
      },
      {
        x: 6.2,
        y: 5.3,
        z: -30.8,
        radius: 0.96,
        points: 225,
        palette: TEAL_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.5,
        moveSpeed: 1.6,
        movePhase: 1.1 + Math.PI,
      },
      {
        x: -1.8,
        y: 6.3,
        z: -34.5,
        radius: 0.94,
        points: 350,
        palette: GOLD_PALETTE,
        movePattern: 'x',
        moveAmplitude: 3.8,
        moveSpeed: 1.55,
        movePhase: 2.0,
      },
      { x: 2.5, y: 7.2, z: -38.0, radius: 0.9, points: 425, palette: GOLD_PALETTE },
    ],
  },

  // Stage 4: Steady Diegetic Crosswind (+3.2 m/s² blowing right)
  {
    stageType: 'disks',
    level: 4,
    name: 'Crosswind Corridor',
    subtitle: 'Read the fluttering arena pennants and aim into the steady crosswind',
    parShots: 9,
    parBullseyes: 2,
    guideFraction: 0.55,
    showImpactMarker: false,
    wind: { baseX: 3.2, baseZ: 0 },
    targets: [
      { x: -5.4, y: 2.9, z: -17.0, radius: 1.15, points: 150, palette: CLASSIC_PALETTE },
      { x: 4.8, y: 3.2, z: -19.5, radius: 1.12, points: 150, palette: CLASSIC_PALETTE },
      { x: -1.2, y: 4.2, z: -22.5, radius: 1.08, points: 175, palette: TEAL_PALETTE },
      {
        x: -6.0,
        y: 4.6,
        z: -25.5,
        radius: 1.05,
        points: 200,
        palette: CLASSIC_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.25,
        moveSpeed: 1.2,
        movePhase: 0.4,
      },
      {
        x: 5.5,
        y: 5.0,
        z: -28.5,
        radius: 1.02,
        points: 225,
        palette: TEAL_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.3,
        moveSpeed: 1.3,
        movePhase: 2.2,
      },
      { x: -2.6, y: 5.8, z: -31.8, radius: 1.0, points: 275, palette: GOLD_PALETTE },
      { x: 2.8, y: 6.4, z: -34.8, radius: 0.96, points: 325, palette: GOLD_PALETTE },
      { x: -0.5, y: 7.2, z: -38.0, radius: 0.94, points: 425, palette: GOLD_PALETTE },
    ],
  },

  // Stage 5 ★ MID-BOSS: Fortified Timber Watchtower (rooted footings + fragile top battlements!)
  {
    stageType: 'boss',
    level: 5,
    bossId: 'watchtower',
    bossLabel: 'Mid-Boss · Stage 5',
    name: 'Timber Watchtower',
    subtitle: 'Anchored footings require a rapid 5-hit barrage to unroot · Topple 80% (Par 7)',
    parShots: 7,
    twoStarShots: 11,
    guideFraction: 0.55,
    showImpactMarker: true,
  },

  // Stage 6: Armored 2-HP Disks & Emerald Chain Resonators
  {
    stageType: 'disks',
    level: 6,
    name: 'Ironclad Foundry',
    subtitle: 'Crack 2-hit Armored disks & detonate Emerald Resonators for chain blasts',
    parShots: 9,
    parBullseyes: 2,
    guideFraction: 0.45,
    showImpactMarker: false,
    wind: { baseX: -1.8, baseZ: 0 },
    targets: [
      {
        x: -5.4,
        y: 3.2,
        z: -18.5,
        radius: 1.06,
        points: 200,
        palette: RESONATOR_PALETTE,
        kind: 'resonator',
      },
      { x: -2.8, y: 3.7, z: -19.2, radius: 1.04, points: 150, palette: CLASSIC_PALETTE },
      {
        x: 0.4,
        y: 4.1,
        z: -22.8,
        radius: 1.12,
        points: 275,
        palette: ARMORED_PALETTE,
        kind: 'armored',
      },
      {
        x: 5.2,
        y: 3.6,
        z: -24.5,
        radius: 1.04,
        points: 200,
        palette: RESONATOR_PALETTE,
        kind: 'resonator',
      },
      { x: 7.4, y: 4.5, z: -25.2, radius: 1.0, points: 175, palette: TEAL_PALETTE },
      {
        x: -3.2,
        y: 5.4,
        z: -29.0,
        radius: 1.05,
        points: 325,
        palette: ARMORED_PALETTE,
        kind: 'armored',
        movePattern: 'x',
        moveAmplitude: 3.2,
        moveSpeed: 1.1,
        movePhase: 0.7,
      },
      {
        x: 3.5,
        y: 5.9,
        z: -32.8,
        radius: 0.98,
        points: 350,
        palette: ARMORED_PALETTE,
        kind: 'armored',
        movePattern: 'y',
        moveAmplitude: 1.2,
        moveSpeed: 1.25,
        movePhase: 1.9,
      },
      {
        x: 0.0,
        y: 6.9,
        z: -36.5,
        radius: 0.94,
        points: 450,
        palette: GOLD_PALETTE,
        movePattern: 'x',
        moveAmplitude: 3.6,
        moveSpeed: 1.35,
        movePhase: 2.6,
      },
    ],
  },

  // Stage 7: 2D Orbits, Iron Blocker Shields, Timed Pop-Ups & Crimson Hazard Decoys
  {
    stageType: 'disks',
    level: 7,
    name: 'Orbit & Aegis',
    subtitle: 'Time sliding shields, catch Pop-Up windows, and avoid Crimson Hazards',
    parShots: 9,
    parBullseyes: 2,
    guideFraction: 0.35,
    showImpactMarker: false,
    wind: { baseX: 2.2, gustAmpX: 1.4, gustPeriodSec: 7.5 },
    targets: [
      {
        x: -5.2,
        y: 3.4,
        z: -18.5,
        radius: 1.05,
        points: 225,
        palette: TEAL_PALETTE,
        shield: { width: 1.9, height: 1.9, amplitude: 2.1, speed: 1.55, phase: 0 },
      },
      {
        x: 5.4,
        y: 3.5,
        z: -20.0,
        radius: 1.08,
        points: 225,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 3.4,
        popupDownSec: 1.6,
        popupPhase: 0,
      },
      {
        x: 0.0,
        y: 4.8,
        z: -24.0,
        radius: 0.98,
        points: 325,
        palette: GOLD_PALETTE,
        movePattern: 'orbit',
        moveAmplitude: 2.6,
        moveAmplitudeY: 1.4,
        moveSpeed: 1.3,
        movePhase: 0,
      },
      {
        x: 0.0,
        y: 4.8,
        z: -23.1,
        radius: 0.84,
        points: 0,
        palette: HAZARD_PALETTE,
        kind: 'hazard',
        movePattern: 'orbit',
        moveAmplitude: 2.6,
        moveAmplitudeY: 1.4,
        moveSpeed: 1.3,
        movePhase: Math.PI,
      },
      {
        x: -4.2,
        y: 5.4,
        z: -28.0,
        radius: 0.96,
        points: 275,
        palette: TEAL_PALETTE,
        movePattern: 'figure8',
        moveAmplitude: 2.8,
        moveAmplitudeY: 1.25,
        moveSpeed: 1.15,
        movePhase: 0.6,
      },
      {
        x: 4.8,
        y: 5.6,
        z: -30.5,
        radius: 1.0,
        points: 275,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 3.0,
        popupDownSec: 1.8,
        popupPhase: 2.4,
      },
      {
        x: 0.0,
        y: 6.4,
        z: -34.5,
        radius: 1.0,
        points: 400,
        palette: ARMORED_PALETTE,
        kind: 'armored',
        shield: { width: 2.1, height: 1.8, amplitude: 2.4, speed: 1.75, phase: 1.4 },
      },
      {
        x: 0.0,
        y: 7.4,
        z: -38.0,
        radius: 0.9,
        points: 475,
        palette: GOLD_PALETTE,
        movePattern: 'x',
        moveAmplitude: 4.2,
        moveSpeed: 1.45,
        movePhase: 1.1,
      },
    ],
  },

  // Stage 8: Shutter Gallery — Timed Pop-Ups, Shifting Gusts & Go/No-Go Hazards
  {
    stageType: 'disks',
    level: 8,
    name: 'Shutter Gallery',
    subtitle: 'Rapid Pop-Up shutters, shifting crosswind gusts, and Crimson Hazard patrols',
    parShots: 9,
    parBullseyes: 2,
    guideFraction: 0.28,
    showImpactMarker: false,
    wind: { baseX: 0, gustAmpX: 2.8, gustPeriodSec: 6.5 },
    targets: [
      {
        x: -6.0,
        y: 3.0,
        z: -17.5,
        radius: 0.96,
        points: 225,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 3.0,
        popupDownSec: 1.7,
        popupPhase: 0,
      },
      {
        x: 6.0,
        y: 3.2,
        z: -19.5,
        radius: 0.96,
        points: 225,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 3.0,
        popupDownSec: 1.7,
        popupPhase: 2.1,
      },
      {
        x: -2.4,
        y: 4.3,
        z: -23.0,
        radius: 0.95,
        points: 250,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 2.9,
        popupDownSec: 1.8,
        popupPhase: 1.0,
      },
      {
        x: 2.6,
        y: 4.6,
        z: -25.5,
        radius: 0.95,
        points: 250,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 2.9,
        popupDownSec: 1.8,
        popupPhase: 3.4,
      },
      // Orbiting Hazard patrolling the mid lane
      {
        x: 0.0,
        y: 4.5,
        z: -24.2,
        radius: 0.85,
        points: 0,
        palette: HAZARD_PALETTE,
        kind: 'hazard',
        movePattern: 'x',
        moveAmplitude: 5.2,
        moveSpeed: 1.8,
        movePhase: 0.5,
      },
      {
        x: -4.8,
        y: 5.8,
        z: -30.0,
        radius: 0.92,
        points: 325,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 2.8,
        popupDownSec: 1.9,
        popupPhase: 0.7,
      },
      {
        x: 4.2,
        y: 6.2,
        z: -33.5,
        radius: 0.92,
        points: 375,
        palette: GOLD_PALETTE,
        movePattern: 'y',
        moveAmplitude: 1.4,
        moveSpeed: 1.5,
        movePhase: 1.6,
      },
      // Second Hazard orbiting the far Gold crown
      {
        x: 0.0,
        y: 7.2,
        z: -38.5,
        radius: 0.88,
        points: 475,
        palette: GOLD_PALETTE,
        movePattern: 'orbit',
        moveAmplitude: 2.8,
        moveAmplitudeY: 1.1,
        moveSpeed: 1.4,
        movePhase: 0,
      },
      {
        x: 0.0,
        y: 7.2,
        z: -37.5,
        radius: 0.8,
        points: 0,
        palette: HAZARD_PALETTE,
        kind: 'hazard',
        movePattern: 'orbit',
        moveAmplitude: 2.8,
        moveAmplitudeY: 1.1,
        moveSpeed: 1.4,
        movePhase: Math.PI,
      },
    ],
  },

  // Stage 9: Grandmaster's Spire — 20% stub guide, strong gusts, long-range compound mastery!
  {
    stageType: 'disks',
    level: 9,
    name: "Grandmaster's Spire",
    subtitle: '20% sighting stub, strong gusts, and long-range compound mastery up to 44 m',
    parShots: 11,
    parBullseyes: 3,
    guideFraction: 0.2,
    showImpactMarker: false,
    wind: { baseX: -2.4, baseZ: 0.6, gustAmpX: 1.8, gustAmpZ: 0.8, gustPeriodSec: 6.0 },
    targets: [
      // Front Resonator + Armored combo
      {
        x: -5.4,
        y: 3.3,
        z: -21.0,
        radius: 0.92,
        points: 250,
        palette: RESONATOR_PALETTE,
        kind: 'resonator',
      },
      {
        x: -2.9,
        y: 3.9,
        z: -21.8,
        radius: 0.92,
        points: 325,
        palette: ARMORED_PALETTE,
        kind: 'armored',
      },
      // Right Shielded Pop-Up
      {
        x: 5.5,
        y: 3.7,
        z: -23.5,
        radius: 0.92,
        points: 325,
        palette: POPUP_PALETTE,
        kind: 'popup',
        popupUpSec: 3.1,
        popupDownSec: 1.6,
        popupPhase: 0.5,
        shield: { width: 1.85, height: 1.75, amplitude: 2.2, speed: 1.7, phase: 0.2 },
      },
      // Depth-pulsing Armored orbiter
      {
        x: 0.2,
        y: 4.8,
        z: -27.5,
        radius: 0.9,
        points: 375,
        palette: ARMORED_PALETTE,
        kind: 'armored',
        movePattern: 'z',
        moveAmplitude: 3.4,
        moveSpeed: 1.4,
        movePhase: 0.9,
      },
      // Figure-8 Teal mid-left
      {
        x: -4.8,
        y: 5.6,
        z: -31.5,
        radius: 0.86,
        points: 325,
        palette: TEAL_PALETTE,
        movePattern: 'figure8',
        moveAmplitude: 3.0,
        moveAmplitudeY: 1.3,
        moveSpeed: 1.35,
        movePhase: 1.2,
      },
      // Mid-right Orbital Gold + Hazard guard
      {
        x: 4.4,
        y: 6.0,
        z: -34.5,
        radius: 0.86,
        points: 400,
        palette: GOLD_PALETTE,
        movePattern: 'orbit',
        moveAmplitude: 2.3,
        moveAmplitudeY: 1.2,
        moveSpeed: 1.45,
        movePhase: 0,
      },
      {
        x: 4.4,
        y: 6.0,
        z: -33.6,
        radius: 0.78,
        points: 0,
        palette: HAZARD_PALETTE,
        kind: 'hazard',
        movePattern: 'orbit',
        moveAmplitude: 2.3,
        moveAmplitudeY: 1.2,
        moveSpeed: 1.45,
        movePhase: Math.PI,
      },
      // Deep Resonator + Shielded Gold pair
      {
        x: -2.2,
        y: 6.8,
        z: -38.5,
        radius: 0.85,
        points: 325,
        palette: RESONATOR_PALETTE,
        kind: 'resonator',
      },
      {
        x: 0.6,
        y: 7.2,
        z: -39.2,
        radius: 0.84,
        points: 450,
        palette: GOLD_PALETTE,
        shield: { width: 1.9, height: 1.6, amplitude: 2.3, speed: 1.85, phase: 2.1 },
      },
      // 44 m Crown Gold target!
      {
        x: 0.0,
        y: 8.2,
        z: -44.0,
        radius: 0.8,
        points: 600,
        palette: GOLD_PALETTE,
        movePattern: 'x',
        moveAmplitude: 3.4,
        moveSpeed: 1.3,
        movePhase: 0.4,
      },
    ],
  },

  // Stage 10 ★★ FINAL BOSS: Celestial Cantilever Pagoda!
  {
    stageType: 'boss',
    level: 10,
    bossId: 'pagoda',
    bossLabel: 'Final Boss · Stage 10',
    name: 'Celestial Cantilever Pagoda',
    subtitle: 'Rooted sky-archway demands a rapid 7-hit barrage under crosswind · Topple 80% (Par 9)',
    parShots: 9,
    twoStarShots: 14,
    guideFraction: 0.35,
    showImpactMarker: true,
    wind: { baseX: 1.8, baseZ: 0 },
  },
];

export const TOTAL_CAMPAIGN_STAGES: number = CAMPAIGN_STAGES.length;
export const FINAL_BOSS_STAGE_NUMBER: number = TOTAL_CAMPAIGN_STAGES;

export function getCampaignStage(stageNumber: number): CampaignStageDefinition {
  const safeNumber = Number.isFinite(stageNumber) ? Math.floor(stageNumber) : 1;
  const index = Math.max(0, Math.min(TOTAL_CAMPAIGN_STAGES - 1, safeNumber - 1));
  return CAMPAIGN_STAGES[index];
}
