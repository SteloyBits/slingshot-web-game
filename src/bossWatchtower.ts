import type { BossTowerDefinition, TowerBlock, TowerMaterial } from './bossTowerTypes';

const CENTER_Z = -21;

function blk(
  x: number,
  yBottom: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  material: TowerMaterial,
  rotY = 0,
  explosive = false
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
  if (rotY !== 0) b.rotY = Number(rotY.toFixed(5));
  if (explosive) b.explosive = true;
  return b;
}

function buildWatchtowerBlocks(): TowerBlock[] {
  const blocks: TowerBlock[] = [];

  // Tier 0 (y = 0..4.2): 4 tall slender wood stilts (0.34m wide) — rock-solid at rest, snap cleanly under iron shot!
  const baseX = 1.45;
  const baseZ = 1.35;
  const legH = 4.2;
  for (const sx of [-baseX, baseX]) {
    for (const sz of [-baseZ, baseZ]) {
      blocks.push(blk(sx, 0, CENTER_Z + sz, 0.34, legH, 0.34, 'wood'));
    }
  }

  // Lower archway beams spanning X (y = 4.2..4.7)
  const deck1Y = legH;
  blocks.push(blk(0, deck1Y, CENTER_Z + baseZ, 4.4, 0.5, 0.64, 'wood'));
  blocks.push(blk(0, deck1Y, CENTER_Z - baseZ, 4.4, 0.5, 0.64, 'wood'));

  // Cross joists spanning Z (y = 4.7..5.2)
  const deck1Mid = deck1Y + 0.5;
  for (const jx of [-1.65, 0, 1.65]) {
    blocks.push(blk(jx, deck1Mid, CENTER_Z, 0.78, 0.5, 4.0, 'wood'));
  }

  // Tier 1 (y = 5.2..8.4): Timber watch-deck columns + 2 explosive oil-cask blocks on center joist!
  const tier1Y = deck1Mid + 0.5; // 5.2
  const col1H = 3.2;
  for (const cx of [-1.65, 1.65]) {
    for (const cz of [-1.4, 1.4]) {
      blocks.push(blk(cx, tier1Y, CENTER_Z + cz, 0.42, col1H, 0.42, 'timber'));
    }
  }
  // Two explosive oil-cask barrels resting squarely on center joist (x = 0, z = ±1.2)
  blocks.push(blk(0, tier1Y, CENTER_Z + 1.2, 0.68, 1.05, 0.68, 'gold', 0.32, true));
  blocks.push(blk(0, tier1Y, CENTER_Z - 1.2, 0.68, 1.05, 0.68, 'gold', -0.32, true));

  // Flared stone/timber gallery deck (y = 8.4..9.45)
  const deck2Y = tier1Y + col1H; // 8.4
  blocks.push(blk(0, deck2Y, CENTER_Z + 1.4, 5.8, 0.55, 0.78, 'timber'));
  blocks.push(blk(0, deck2Y, CENTER_Z - 1.4, 5.8, 0.55, 0.78, 'timber'));
  const deck2Mid = deck2Y + 0.55; // 8.95
  for (const jx of [-2.05, 0, 2.05]) {
    blocks.push(blk(jx, deck2Mid, CENTER_Z, 0.85, 0.5, 4.4, 'wood'));
  }

  // Tier 2 (y = 9.45..12.55): Flared lookout hall + asymmetric parapets
  const tier2Y = deck2Mid + 0.5; // 9.45
  const col2H = 3.1;
  for (const cx of [-2.05, 2.05]) {
    for (const cz of [-1.5, 1.5]) {
      blocks.push(blk(cx, tier2Y, CENTER_Z + cz, 0.44, col2H, 0.44, 'stone'));
    }
  }
  blocks.push(blk(-2.05, tier2Y, CENTER_Z, 0.72, 1.1, 1.1, 'stone', 0.4));
  blocks.push(blk(2.05, tier2Y, CENTER_Z, 0.82, 1.35, 1.15, 'timber', -0.36));

  // Flared upper cornice roof deck (y = 12.55..13.65)
  const deck3Y = tier2Y + col2H; // 12.55
  blocks.push(blk(0, deck3Y, CENTER_Z + 1.5, 6.6, 0.58, 0.82, 'stone'));
  blocks.push(blk(0, deck3Y, CENTER_Z - 1.5, 6.6, 0.58, 0.82, 'stone'));
  const deck3Mid = deck3Y + 0.58; // 13.13
  for (const jx of [-1.9, 0, 1.9]) {
    blocks.push(blk(jx, deck3Mid, CENTER_Z, 0.9, 0.52, 4.6, 'timber'));
  }

  // Tier 3 (y = 13.65..17.6): High-CoG golden belfry crown & twisted beacon spire
  const tier3Y = deck3Mid + 0.52; // 13.65
  const belfryH = 2.3;
  for (const bx of [-1.9, 1.9]) {
    for (const bz of [-1.4, 1.4]) {
      blocks.push(blk(bx, tier3Y, CENTER_Z + bz, 0.46, belfryH, 0.46, 'stone'));
    }
  }
  const capY = tier3Y + belfryH; // 15.95
  blocks.push(blk(0, capY, CENTER_Z + 1.4, 5.4, 0.62, 0.82, 'gold'));
  blocks.push(blk(0, capY, CENTER_Z - 1.4, 5.4, 0.62, 0.82, 'gold'));

  const peakBase = capY + 0.62; // 16.57
  blocks.push(blk(0, peakBase, CENTER_Z, 2.0, 0.62, 3.8, 'gold'));
  blocks.push(blk(0, peakBase + 0.62, CENTER_Z, 1.45, 0.85, 1.45, 'iron', Math.PI / 4));
  blocks.push(blk(0.25, peakBase + 1.47, CENTER_Z, 0.82, 1.15, 0.82, 'gold', Math.PI / 6));

  return blocks;
}

export const WATCHTOWER_BOSS: BossTowerDefinition = {
  name: 'Timber Watchtower',
  description:
    'A flared 40-block timber-and-stone fortress packed with explosive oil casks on its lower gallery.',
  centerZ: CENTER_Z,
  blocks: buildWatchtowerBlocks(),
};

export const BOSS_TOWER: BossTowerDefinition = WATCHTOWER_BOSS;
export default WATCHTOWER_BOSS;
