import type { BossTowerDefinition, TowerBlock, TowerMaterial } from './bossTowerTypes';

const CENTER_Z = -22;
const DEG = Math.PI / 180;

function makeBlock(
  x: number,
  yBottom: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  material: TowerMaterial,
  rotX = 0,
  rotY = 0,
  rotZ = 0
): TowerBlock {
  const b: TowerBlock = {
    x: Number(x.toFixed(4)),
    y: Number((yBottom + sy * 0.5).toFixed(4)),
    z: Number(z.toFixed(4)),
    sx: Number(sx.toFixed(4)),
    sy: Number(sy.toFixed(4)),
    sz: Number(sz.toFixed(4)),
    material,
  };
  if (rotX !== 0) b.rotX = Number(rotX.toFixed(5));
  if (rotY !== 0) b.rotY = Number(rotY.toFixed(5));
  if (rotZ !== 0) b.rotZ = Number(rotZ.toFixed(5));
  return b;
}

/**
 * Adds a rock-solid pitched pagoda eave slab (rotZ = tiltDeg, rotY = yawDeg)
 * resting flush on a horizontal deck at yBase, supported by an exact-height
 * wide stepped bracket prop underneath its raised side (zero gap, zero overlap).
 */
function addPitchedEave(
  blocks: TowerBlock[],
  xCenter: number,
  yBase: number,
  zCenter: number,
  length: number,
  thickness: number,
  width: number,
  yawDeg: number,
  tiltDeg: number,
  slabMat: TowerMaterial,
  propMat: TowerMaterial = 'timber'
): void {
  const yaw = yawDeg * DEG;
  const tilt = tiltDeg * DEG;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const tt = Math.tan(tilt);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);

  const uLow = -0.5 * length * ct + 0.5 * thickness * st;
  const slabYCenter = yBase + 0.5 * length * st + 0.5 * thickness * ct;

  const wProp = 0.34;
  const uL = Math.max(0.18, length * 0.18);
  const uProp = uL + 0.5 * wProp;
  const hProp = (uL - uLow) * tt;

  const propX = xCenter + uProp * cy;
  const propZ = zCenter - uProp * sy;

  blocks.push(makeBlock(propX, yBase, propZ, wProp, hProp, width, propMat, 0, yaw, 0));

  const slab: TowerBlock = {
    x: Number(xCenter.toFixed(4)),
    y: Number(slabYCenter.toFixed(4)),
    z: Number(zCenter.toFixed(4)),
    sx: Number(length.toFixed(4)),
    sy: Number(thickness.toFixed(4)),
    sz: Number(width.toFixed(4)),
    material: slabMat,
  };
  if (yaw !== 0) slab.rotY = Number(yaw.toFixed(5));
  if (tilt !== 0) slab.rotZ = Number(tilt.toFixed(5));
  blocks.push(slab);
}

function buildTower(): TowerBlock[] {
  const blocks: TowerBlock[] = [];
  const cz = CENTER_Z;
  const zB = cz - 0.62;
  const zF = cz + 0.62;

  // =========================================================================
  // LAYER 1 (y = 0 .. 8.0m): SLENDER STONE SKY ARCHWAY GROUND LEGS
  // Slender 0.34m stone columns (same mass as 0.54m wood -> half Rapier sag,
  // tiny baseFootprint ~1.84m, yet 3 shots blast 3 of 4 legs cleanly!).
  // Front legs at ±1.00 (Shot 1 & 2!), Rear-Left at -0.84 (Shot 3!), Rear-Right +0.88.
  // =========================================================================
  const h0 = 8.0;
  blocks.push(makeBlock(-1.00, 0, zF, 0.34, h0, 0.34, 'stone')); // Shot 1
  blocks.push(makeBlock(1.00, 0, zF, 0.34, h0, 0.34, 'stone'));  // Shot 2
  blocks.push(makeBlock(-0.84, 0, zB, 0.34, h0, 0.34, 'stone')); // Shot 3
  blocks.push(makeBlock(0.88, 0, zB, 0.34, h0, 0.34, 'stone'));

  // =========================================================================
  // LAYER 2 (y = 8.0 .. 16.0m): UPPER SKY ARCHWAY SHAFT (4 collinear stone cols)
  // =========================================================================
  const y1 = h0; // 8.0
  const h1 = 8.0;
  blocks.push(makeBlock(-0.96, y1, zF, 0.34, h1, 0.34, 'stone'));
  blocks.push(makeBlock(0.96, y1, zF, 0.34, h1, 0.34, 'stone'));
  blocks.push(makeBlock(-0.86, y1, zB, 0.34, h1, 0.34, 'stone'));
  blocks.push(makeBlock(0.88, y1, zB, 0.34, h1, 0.34, 'stone'));

  // =========================================================================
  // LAYER 3 (y = 16.0 .. 16.55m): ZERO-TWIST PAGODA TIER 1 ARCH DECK
  // Offset ±0.55 is STRICTLY INSIDE ±0.92 columns (ZERO tipping twist!) AND
  // > 0.20m clear of columns (BOTH count as spanning Arches #1 & #2!).
  // Rear spans [-4.55, +3.45], Front spans [-3.45, +4.55].
  // =========================================================================
  const yT1 = y1 + h1; // 16.0
  const tT1 = 0.55;
  blocks.push(makeBlock(-0.55, yT1, zB, 8.0, tT1, 0.42, 'timber'));
  blocks.push(makeBlock(0.55, yT1, zF, 8.0, tT1, 0.42, 'timber'));

  // =========================================================================
  // LAYER 4 (y = 16.55 .. 24.55m): TIER 1 CORE COLUMNS + ULTRA-STIFF WINGS
  // =========================================================================
  const yC1 = yT1 + tT1; // 16.55
  const hC1 = 8.0;
  blocks.push(makeBlock(-0.92, yC1, zB, 0.38, hC1, 0.38, 'timber'));
  blocks.push(makeBlock(0.92, yC1, zB, 0.38, hC1, 0.38, 'timber'));
  blocks.push(makeBlock(-0.92, yC1, zF, 0.38, hC1, 0.38, 'timber'));
  blocks.push(makeBlock(0.92, yC1, zF, 0.38, hC1, 0.38, 'timber'));

  // --- Tier 1 Left-Rear 3-Eave Pagoda Wing (on Rear [-4.55, -1.20], zB) ---
  blocks.push(makeBlock(-4.35, yC1, zB, 0.25, 2.1, 0.25, 'wood'));
  blocks.push(makeBlock(-1.55, yC1, zB, 0.25, 2.1, 0.25, 'wood'));
  blocks.push(makeBlock(-3.85, yC1 + 2.1, zB, 5.3, 0.20, 0.26, 'wood')); // Arch #3

  blocks.push(makeBlock(-4.35, yC1 + 2.30, zB, 0.25, 2.2, 0.25, 'wood'));
  blocks.push(makeBlock(-1.55, yC1 + 2.30, zB, 0.25, 2.2, 0.25, 'wood'));
  blocks.push(makeBlock(-3.90, yC1 + 4.50, zB, 5.4, 0.20, 0.26, 'wood')); // Arch #4

  blocks.push(makeBlock(-4.35, yC1 + 4.70, zB, 0.25, 2.3, 0.25, 'wood'));
  blocks.push(makeBlock(-1.55, yC1 + 4.70, zB, 0.25, 2.3, 0.25, 'wood'));
  blocks.push(makeBlock(-3.90, yC1 + 7.00, zB, 5.4, 0.20, 0.26, 'wood')); // Arch #5

  // Zero-tilt pitched-eave pad on Left-Rear Story 2 (between -4.35 & -1.55 -> center -2.95, sx=2.3)
  blocks.push(makeBlock(-2.95, yC1 + 4.70, zB, 2.3, 0.20, 1.25, 'wood'));
  addPitchedEave(blocks, -3.50, yC1 + 4.90, zB - 0.28, 1.12, 0.20, 0.25, 12, 16, 'wood');
  addPitchedEave(blocks, -2.40, yC1 + 4.90, zB + 0.28, 1.12, 0.20, 0.25, 22, 26, 'wood');
  addPitchedEave(blocks, -2.95, yC1 + 7.20, zB, 1.8, 0.20, 0.25, 0, 11, 'wood');

  // --- Tier 1 Right-Front 2-Eave Staggered Wing (posts +4.35 & +1.65) ---
  blocks.push(makeBlock(4.35, yC1, zF, 0.25, 3.5, 0.25, 'wood'));
  blocks.push(makeBlock(1.65, yC1, zF, 0.25, 3.5, 0.25, 'wood'));
  blocks.push(makeBlock(3.85, yC1 + 3.5, zF, 5.3, 0.20, 0.26, 'wood')); // Arch #6

  blocks.push(makeBlock(4.35, yC1 + 3.70, zF, 0.25, 2.9, 0.25, 'wood'));
  blocks.push(makeBlock(1.65, yC1 + 3.70, zF, 0.25, 2.9, 0.25, 'wood'));
  blocks.push(makeBlock(3.90, yC1 + 6.60, zF, 5.4, 0.20, 0.26, 'wood')); // Arch #7

  // Zero-tilt pitched-eave pad on Right-Front Story 1 (+3.00, sx=2.2)
  blocks.push(makeBlock(3.00, yC1 + 3.70, zF, 2.2, 0.20, 1.25, 'wood'));
  addPitchedEave(blocks, 3.52, yC1 + 3.90, zF - 0.28, 1.12, 0.20, 0.25, 32, 16, 'wood');
  addPitchedEave(blocks, 2.48, yC1 + 3.90, zF + 0.28, 1.12, 0.20, 0.25, 42, 26, 'wood');
  addPitchedEave(blocks, 3.00, yC1 + 6.80, zF, 1.4, 0.20, 0.25, 0, 16, 'wood');

  // --- Tier 1 Off-Center Stiff Z-Arches ---
  blocks.push(makeBlock(-2.45, yC1, cz - 0.35, 0.25, 0.22, 8.0, 'wood')); // Arch #8
  blocks.push(makeBlock(2.55, yC1, cz + 0.35, 0.25, 0.22, 8.0, 'wood')); // Arch #9
  blocks.push(makeBlock(2.55, yC1 + 0.22, cz + 3.6, 0.25, 2.7, 0.25, 'wood'));
  blocks.push(makeBlock(2.55, yC1 + 0.22, cz - 2.9, 0.25, 2.7, 0.25, 'wood'));
  blocks.push(makeBlock(2.55, yC1 + 2.92, cz + 0.35, 0.26, 0.20, 8.0, 'wood')); // Arch #10

  // --- Tier 1 Central Pavilion Terrace & Pitched Eaves (Arch #11!) ---
  blocks.push(makeBlock(0.0, yC1, cz, 1.32, 0.22, 2.2, 'wood'));
  addPitchedEave(blocks, 0.0, yC1 + 0.22, cz - 0.55, 1.12, 0.20, 0.25, 12, 26, 'wood');
  addPitchedEave(blocks, 0.0, yC1 + 0.22, cz + 0.55, 1.12, 0.20, 0.25, 22, 16, 'wood');

  // =========================================================================
  // LAYER 5 (y = 24.55 .. 25.10m): ZERO-TWIST PAGODA TIER 2 CROWN DECK
  // =========================================================================
  const yT2 = yC1 + hC1; // 24.55
  const tT2 = 0.55;
  blocks.push(makeBlock(0.55, yT2, zB, 8.0, tT2, 0.44, 'timber'));
  blocks.push(makeBlock(-0.55, yT2, zF, 8.0, tT2, 0.44, 'timber'));

  // =========================================================================
  // LAYER 6 (y = 25.10 .. 33.10m): HEAVY GOLD & IRON CROWN + TIER 2 SKY WINGS
  // =========================================================================
  const yC2 = yT2 + tT2; // 25.10
  const hCrown = 8.0;
  // Heavier gold & iron crown monoliths -> higher CoG & scatter!
  // gold 0.72^2*3.6 = 1.866/m; iron 0.667^2*4.2 = 1.868/m
  blocks.push(makeBlock(-0.92, yC2, zB, 0.72, hCrown, 0.72, 'gold', 0, 14 * DEG, 0));
  blocks.push(makeBlock(0.92, yC2, zB, 0.667, hCrown, 0.667, 'iron', 0, -24 * DEG, 0));
  blocks.push(makeBlock(-0.92, yC2, zF, 0.667, hCrown, 0.667, 'iron', 0, 34 * DEG, 0));
  blocks.push(makeBlock(0.92, yC2, zF, 0.72, hCrown, 0.72, 'gold', 0, -44 * DEG, 0));

  // --- Tier 2 Right-Rear 2-Eave Sky Gallery (posts +4.35 & +1.75) ---
  blocks.push(makeBlock(4.35, yC2, zB, 0.25, 2.8, 0.25, 'wood'));
  blocks.push(makeBlock(1.75, yC2, zB, 0.25, 2.8, 0.25, 'wood'));
  blocks.push(makeBlock(3.95, yC2 + 2.8, zB, 4.9, 0.20, 0.26, 'wood')); // Arch #15, [+1.50, +6.40]

  blocks.push(makeBlock(4.35, yC2 + 3.00, zB, 0.25, 3.6, 0.25, 'wood'));
  blocks.push(makeBlock(1.75, yC2 + 3.00, zB, 0.25, 3.6, 0.25, 'wood'));
  blocks.push(makeBlock(4.00, yC2 + 6.60, zB, 5.0, 0.20, 0.26, 'wood')); // Arch #16, [+1.50, +6.50]

  blocks.push(makeBlock(3.05, yC2 + 3.00, zB, 2.1, 0.20, 1.25, 'wood'));
  addPitchedEave(blocks, 3.55, yC2 + 3.20, zB - 0.28, 1.12, 0.20, 0.25, 32, 21, 'wood');
  addPitchedEave(blocks, 2.55, yC2 + 3.20, zB + 0.28, 1.12, 0.20, 0.25, 42, 21, 'wood');
  addPitchedEave(blocks, 3.05, yC2 + 6.80, zB, 1.3, 0.20, 0.25, 0, 21, 'wood');

  // --- Tier 2 Left-Front 2-Eave Sky Gallery (posts -4.35 & -1.75) ---
  blocks.push(makeBlock(-4.35, yC2, zF, 0.25, 3.9, 0.25, 'wood'));
  blocks.push(makeBlock(-1.75, yC2, zF, 0.25, 3.9, 0.25, 'wood'));
  blocks.push(makeBlock(-3.95, yC2 + 3.9, zF, 4.9, 0.20, 0.26, 'wood')); // Arch #17, [-6.40, -1.50]

  blocks.push(makeBlock(-4.35, yC2 + 4.10, zF, 0.25, 2.9, 0.25, 'wood'));
  blocks.push(makeBlock(-1.75, yC2 + 4.10, zF, 0.25, 2.9, 0.25, 'wood'));
  blocks.push(makeBlock(-4.00, yC2 + 7.00, zF, 5.0, 0.20, 0.26, 'wood')); // Arch #18, [-6.50, -1.50]

  blocks.push(makeBlock(-3.05, yC2 + 4.10, zF, 2.1, 0.20, 1.25, 'wood'));
  addPitchedEave(blocks, -3.55, yC2 + 4.30, zF - 0.28, 1.12, 0.20, 0.25, 12, 21, 'wood');
  addPitchedEave(blocks, -2.55, yC2 + 4.30, zF + 0.28, 1.12, 0.20, 0.25, 22, 31, 'wood');
  addPitchedEave(blocks, -3.05, yC2 + 7.20, zF, 1.2, 0.20, 0.25, 0, 26, 'wood');

  // --- Tier 2 Off-Center Stiff Z-Arches ---
  blocks.push(makeBlock(2.45, yC2, cz - 0.35, 0.25, 0.22, 8.0, 'wood'));
  blocks.push(makeBlock(2.45, yC2 + 0.22, cz - 3.6, 0.25, 2.1, 0.25, 'wood'));
  blocks.push(makeBlock(2.45, yC2 + 0.22, cz + 2.9, 0.25, 2.1, 0.25, 'wood'));
  blocks.push(makeBlock(2.45, yC2 + 2.32, cz - 0.35, 0.26, 0.20, 8.0, 'wood'));

  blocks.push(makeBlock(-2.55, yC2, cz + 0.35, 0.25, 0.22, 8.0, 'wood'));

  return blocks;
}

export const BOSS_TOWER: BossTowerDefinition = {
  name: 'Celestial Cantilever Pagoda',
  description:
    'A slender stone sky archway carrying zero-twist asymmetric cantilevered pagoda decks, multi-eave open galleries, pitched upturned eaves, and towering rotated gold-and-iron crown spires.',
  centerZ: CENTER_Z,
  footingMaxY: 16.6,
  fragileMinY: 28.2,
  barrageHitsRequired: 7,
  blocks: buildTower(),
};

export default BOSS_TOWER;
