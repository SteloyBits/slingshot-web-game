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
  fragile = false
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
  if (fragile) b.fragile = true;
  return b;
}

function buildWatchtowerBlocks(): TowerBlock[] {
  const blocks: TowerBlock[] = [];

  // Tier 0 Rooted Footings (y = 0..5.2): 4 anchored stilts + archway lintels + foundation deck
  const baseX = 1.45;
  const baseZ = 1.35;
  const legH = 4.2;
  for (const sx of [-baseX, baseX]) {
    for (const sz of [-baseZ, baseZ]) {
      blocks.push(blk(sx, 0, CENTER_Z + sz, 0.34, legH, 0.34, 'wood'));
    }
  }

  const deck1Y = legH;
  blocks.push(blk(0, deck1Y, CENTER_Z + baseZ, 4.4, 0.5, 0.64, 'timber'));
  blocks.push(blk(0, deck1Y, CENTER_Z - baseZ, 4.4, 0.5, 0.64, 'timber'));

  const deck1Mid = deck1Y + 0.5;
  for (const jx of [-1.65, 0, 1.65]) {
    blocks.push(blk(jx, deck1Mid, CENTER_Z, 0.78, 0.5, 4.0, 'timber'));
  }

  // Tier 1 Sturdy Lower Gallery (y = 5.2..9.45): Solid masonry braces (no 1-shot explosives!)
  const tier1Y = deck1Mid + 0.5; // 5.2
  const col1H = 3.2;
  for (const cx of [-1.65, 1.65]) {
    for (const cz of [-1.4, 1.4]) {
      blocks.push(blk(cx, tier1Y, CENTER_Z + cz, 0.44, col1H, 0.44, 'stone'));
    }
  }
  blocks.push(blk(0, tier1Y, CENTER_Z + 1.2, 0.72, 1.1, 0.72, 'iron', 0.32));
  blocks.push(blk(0, tier1Y, CENTER_Z - 1.2, 0.72, 1.1, 0.72, 'iron', -0.32));

  const deck2Y = tier1Y + col1H; // 8.4
  blocks.push(blk(0, deck2Y, CENTER_Z + 1.4, 5.8, 0.55, 0.78, 'stone'));
  blocks.push(blk(0, deck2Y, CENTER_Z - 1.4, 5.8, 0.55, 0.78, 'stone'));
  const deck2Mid = deck2Y + 0.55; // 8.95
  for (const jx of [-2.05, 0, 2.05]) {
    blocks.push(blk(jx, deck2Mid, CENTER_Z, 0.85, 0.5, 4.4, 'timber'));
  }

  // Tier 2 Upper Lookout (y = 9.45..13.65) + Fragile outer sentry crenelations
  const tier2Y = deck2Mid + 0.5; // 9.45
  const col2H = 3.1;
  for (const cx of [-2.05, 2.05]) {
    for (const cz of [-1.5, 1.5]) {
      blocks.push(blk(cx, tier2Y, CENTER_Z + cz, 0.44, col2H, 0.44, 'timber'));
    }
  }
  blocks.push(blk(-2.05, tier2Y, CENTER_Z, 0.65, 1.1, 0.95, 'wood', 0.4));
  blocks.push(blk(2.05, tier2Y, CENTER_Z, 0.65, 1.25, 0.95, 'wood', -0.36));

  const deck3Y = tier2Y + col2H; // 12.55
  blocks.push(blk(0, deck3Y, CENTER_Z + 1.5, 6.6, 0.58, 0.82, 'wood'));
  blocks.push(blk(0, deck3Y, CENTER_Z - 1.5, 6.6, 0.58, 0.82, 'wood'));
  const deck3Mid = deck3Y + 0.58; // 13.13
  for (const jx of [-1.9, 0, 1.9]) {
    blocks.push(blk(jx, deck3Mid, CENTER_Z, 0.9, 0.52, 4.6, 'wood'));
  }

  // Tier 3 Fragile Top Stackings: Belfry columns, precarious roof merlons & tall finial spire!
  const tier3Y = deck3Mid + 0.52; // 13.65
  const belfryH = 2.3;
  for (const bx of [-1.9, 1.9]) {
    for (const bz of [-1.4, 1.4]) {
      blocks.push(blk(bx, tier3Y, CENTER_Z + bz, 0.42, belfryH, 0.42, 'wood'));
    }
  }
  // Fragile outer corner merlons on the roof ledge (shake off on base tremors!)
  blocks.push(blk(-2.95, deck3Y + 0.58, CENTER_Z + 1.5, 0.48, 0.85, 0.48, 'wood', 0.25, true));
  blocks.push(blk(2.95, deck3Y + 0.58, CENTER_Z + 1.5, 0.48, 0.85, 0.48, 'wood', -0.25, true));
  blocks.push(blk(-2.95, deck3Y + 0.58, CENTER_Z - 1.5, 0.48, 0.85, 0.48, 'wood', -0.25, true));
  blocks.push(blk(2.95, deck3Y + 0.58, CENTER_Z - 1.5, 0.48, 0.85, 0.48, 'wood', 0.25, true));

  const capY = tier3Y + belfryH; // 15.95
  blocks.push(blk(0, capY, CENTER_Z + 1.4, 5.4, 0.58, 0.78, 'gold'));
  blocks.push(blk(0, capY, CENTER_Z - 1.4, 5.4, 0.58, 0.78, 'gold'));
  // Fragile upper gable finials on the cap ends
  blocks.push(blk(-2.35, capY + 0.58, CENTER_Z + 1.4, 0.46, 0.92, 0.46, 'gold', 0.35, true));
  blocks.push(blk(2.35, capY + 0.58, CENTER_Z + 1.4, 0.46, 0.92, 0.46, 'gold', -0.35, true));

  const peakBase = capY + 0.58; // 16.53
  blocks.push(blk(0, peakBase, CENTER_Z, 2.0, 0.58, 3.8, 'gold', 0, true));
  blocks.push(blk(0, peakBase + 0.58, CENTER_Z, 1.35, 0.82, 1.35, 'iron', Math.PI / 4, true));
  blocks.push(blk(0, peakBase + 1.4, CENTER_Z, 0.78, 1.1, 0.78, 'gold', Math.PI / 6, true));
  blocks.push(blk(0, peakBase + 2.5, CENTER_Z, 0.44, 1.15, 0.44, 'gold', Math.PI / 3, true));

  return blocks;
}

export const WATCHTOWER_BOSS: BossTowerDefinition = {
  name: 'Timber Watchtower',
  description:
    'A fortified 47-block watchtower with iron-anchored footings and fragile upper battlements.',
  centerZ: CENTER_Z,
  footingMaxY: 5.3,
  fragileMinY: 16.2,
  barrageHitsRequired: 5,
  blocks: buildWatchtowerBlocks(),
};

export const BOSS_TOWER: BossTowerDefinition = WATCHTOWER_BOSS;
export default WATCHTOWER_BOSS;
