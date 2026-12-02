export type TowerMaterial = 'stone' | 'wood' | 'timber' | 'gold' | 'iron' | 'marble';

export interface TowerBlock {
  /** World X center (tower centered around x = 0) */
  x: number;
  /** World Y center (ground plane is y = 0; bottom of block is y - sy/2) */
  y: number;
  /** World Z center (tower centered around centerZ, typically -22) */
  z: number;
  /** Full dimensions: width (X), height (Y), depth (Z) */
  sx: number;
  sy: number;
  sz: number;
  /** Optional Euler rotations in radians (XYZ order) */
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  /** Structural material controlling density, friction, restitution, and visual look */
  material: TowerMaterial;
  /** Optional explosive oil-cask block that detonates with radial impulse when disturbed */
  explosive?: boolean;
  /** Optional flag marking a precarious upper ornament/battlement that shakes loose on base tremors */
  fragile?: boolean;
}

export interface BossTowerDefinition {
  name: string;
  description: string;
  centerZ: number;
  /** Blocks with bottom Y below this threshold form the rigid rooted foundation footings */
  footingMaxY?: number;
  /** Blocks with bottom Y at or above this threshold behave as fragile upper stackings */
  fragileMinY?: number;
  /** Number of rapid high-power base hits required within the barrage window to unroot footings */
  barrageHitsRequired?: number;
  blocks: TowerBlock[];
}

export interface MaterialPhysics {
  density: number;
  friction: number;
  restitution: number;
  color: number;
  roughness: number;
  metalness: number;
}

export const TOWER_MATERIALS: Record<TowerMaterial, MaterialPhysics> = {
  stone: {
    density: 2.4,
    friction: 0.78,
    restitution: 0.12,
    color: 0x8b95a5,
    roughness: 0.88,
    metalness: 0.08,
  },
  marble: {
    density: 2.5,
    friction: 0.72,
    restitution: 0.15,
    color: 0xe2e8f0,
    roughness: 0.42,
    metalness: 0.12,
  },
  iron: {
    density: 4.2,
    friction: 0.68,
    restitution: 0.18,
    color: 0x334155,
    roughness: 0.38,
    metalness: 0.82,
  },
  wood: {
    density: 0.95,
    friction: 0.74,
    restitution: 0.18,
    color: 0xb47b48,
    roughness: 0.78,
    metalness: 0.04,
  },
  timber: {
    density: 1.15,
    friction: 0.76,
    restitution: 0.15,
    color: 0x6f4324,
    roughness: 0.84,
    metalness: 0.05,
  },
  gold: {
    density: 3.6,
    friction: 0.66,
    restitution: 0.22,
    color: 0xf59e0b,
    roughness: 0.28,
    metalness: 0.88,
  },
};

export const BOSS_PHYSICS_CONFIG = {
  gravityY: -9.81,
  fixedDt: 1 / 60,
  shotOrigin: { x: 0, y: 2.45, z: 0 },
  projectileRadius: 0.24,
  projectileDensity: 9.0,
  projectileSpeed: 48,
} as const;
