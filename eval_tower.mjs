#!/usr/bin/env node
/**
 * Deterministic headless Rapier evaluator for 3D Boss Level towers.
 *
 * Usage:
 *   node eval_tower.mjs <path-to-tower-module> [--json]
 *
 * Scores a BossTowerDefinition out of 100 points:
 *   1. Stands still    (10 pts) - 3s no-shot stability check. Hard gate: 0 overall if blocks drift or tip.
 *   2. Balance         (30 pts) - Tall towers with a high center of gravity & non-pyramid mass distribution.
 *   3. 3-shot collapse (35 pts) - Shoot left, right, and center lower supports; reward knockdown, CoG drop, scatter.
 *   4. Architecture    (25 pts) - Reward arches, overhangs, flare-outs, varied angles, and asymmetry.
 *
 * Uses diminishing-return curves throughout so 50-80 is typical for strong designs.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import RAPIER from '@dimforge/rapier3d-compat';

const GRAVITY_Y = -9.81;
const FIXED_DT = 1 / 60;
const SHOT_ORIGIN = { x: 0, y: 2.45, z: 0 };
const PROJECTILE_RADIUS = 0.24;
const PROJECTILE_DENSITY = 9.0;
const PROJECTILE_SPEED = 48.0;

const MATERIAL_PHYSICS = {
  stone: { density: 2.4, friction: 0.78, restitution: 0.12 },
  marble: { density: 2.5, friction: 0.72, restitution: 0.15 },
  iron: { density: 4.2, friction: 0.68, restitution: 0.18 },
  wood: { density: 0.95, friction: 0.74, restitution: 0.18 },
  timber: { density: 1.15, friction: 0.76, restitution: 0.15 },
  gold: { density: 3.6, friction: 0.66, restitution: 0.22 },
};

// Diminishing return helper: maps x >= 0 smoothly into [0, 1)
function dr(x, halfPoint) {
  if (x <= 0) return 0;
  return x / (x + halfPoint);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function eulerXYZToQuat(rx = 0, ry = 0, rz = 0) {
  const c1 = Math.cos(rx * 0.5);
  const s1 = Math.sin(rx * 0.5);
  const c2 = Math.cos(ry * 0.5);
  const s2 = Math.sin(ry * 0.5);
  const c3 = Math.cos(rz * 0.5);
  const s3 = Math.sin(rz * 0.5);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 + s1 * s2 * c3,
    w: c1 * c2 * c3 - s1 * s2 * s3,
  };
}

function quatAngleDeg(a, b) {
  const dot = clamp(Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w), 0, 1);
  return (2 * Math.acos(dot) * 180) / Math.PI;
}

function rotateVecByQuat(v, q) {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

function blockWorldAabb(block) {
  const q = eulerXYZToQuat(block.rotX ?? 0, block.rotY ?? 0, block.rotZ ?? 0);
  const hx = block.sx * 0.5;
  const hy = block.sy * 0.5;
  const hz = block.sz * 0.5;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const dx of [-hx, hx]) {
    for (const dy of [-hy, hy]) {
      for (const dz of [-hz, hz]) {
        const p = rotateVecByQuat({ x: dx, y: dy, z: dz }, q);
        const wx = block.x + p.x;
        const wy = block.y + p.y;
        const wz = block.z + p.z;
        if (wx < minX) minX = wx;
        if (wx > maxX) maxX = wx;
        if (wy < minY) minY = wy;
        if (wy > maxY) maxY = wy;
        if (wz < minZ) minZ = wz;
        if (wz > maxZ) maxZ = wz;
      }
    }
  }

  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function getMaterialPhysics(material) {
  return Object.hasOwn(MATERIAL_PHYSICS, material)
    ? MATERIAL_PHYSICS[material]
    : MATERIAL_PHYSICS.stone;
}

function blockMass(block) {
  const mat = getMaterialPhysics(block.material);
  return block.sx * block.sy * block.sz * mat.density;
}

function createSimulationWorld(blocks) {
  const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
  world.timestep = FIXED_DT;

  // Ground plane (top face at y = 0)
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, -40)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(90, 0.5, 90).setFriction(0.8).setRestitution(0.2),
    groundBody
  );

  const bodies = [];
  const initialStates = [];

  for (const b of blocks) {
    const mat = getMaterialPhysics(b.material);
    const q = eulerXYZToQuat(b.rotX ?? 0, b.rotY ?? 0, b.rotZ ?? 0);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(b.x, b.y, b.z)
      .setRotation(q)
      .setLinearDamping(0.08)
      .setAngularDamping(0.12);
    const body = world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(b.sx * 0.5, b.sy * 0.5, b.sz * 0.5)
      .setDensity(mat.density)
      .setFriction(mat.friction)
      .setRestitution(mat.restitution);
    world.createCollider(colliderDesc, body);

    bodies.push(body);
    initialStates.push({
      x: b.x,
      y: b.y,
      z: b.z,
      q,
      mass: blockMass(b),
    });
  }

  return { world, bodies, initialStates };
}

function validateTower(tower) {
  const errors = [];
  if (!tower || !Array.isArray(tower.blocks)) {
    return ['Tower definition must export an object with a blocks array.'];
  }
  const n = tower.blocks.length;
  if (n < 10) errors.push(`Too few blocks (${n} < 10 minimum).`);
  if (n > 90) errors.push(`Too many blocks (${n} > 90 maximum).`);

  for (let i = 0; i < n; i++) {
    const b = tower.blocks[i];
    if (
      !Number.isFinite(b.x) ||
      !Number.isFinite(b.y) ||
      !Number.isFinite(b.z) ||
      !Number.isFinite(b.sx) ||
      !Number.isFinite(b.sy) ||
      !Number.isFinite(b.sz)
    ) {
      errors.push(`Block ${i} has non-finite coordinates or dimensions.`);
      continue;
    }
    if (b.sx < 0.25 || b.sy < 0.2 || b.sz < 0.25) {
      errors.push(`Block ${i} is too thin (${b.sx}x${b.sy}x${b.sz}).`);
    }
    if (b.sx > 8 || b.sy > 8 || b.sz > 8) {
      errors.push(`Block ${i} exceeds max dimension 8m (${b.sx}x${b.sy}x${b.sz}).`);
    }
    const aabb = blockWorldAabb(b);
    if (aabb.minY < -0.04) {
      errors.push(`Block ${i} penetrates ground (minY=${aabb.minY.toFixed(3)}).`);
    }
    if (aabb.minX < -11.5 || aabb.maxX > 11.5) {
      errors.push(`Block ${i} exits arena X corridor (${aabb.minX.toFixed(2)}..${aabb.maxX.toFixed(2)}).`);
    }
    if (aabb.minZ < -32 || aabb.maxZ > -14) {
      errors.push(`Block ${i} outside boss Z zone [-32, -14] (${aabb.minZ.toFixed(2)}..${aabb.maxZ.toFixed(2)}).`);
    }
  }
  return errors;
}

// 1. Stands Still (10 pts) — 3 seconds no shots, hard gate to 0 overall on drift/tip
function evaluateStandsStill(blocks) {
  const { world, bodies, initialStates } = createSimulationWorld(blocks);

  const steps = 180; // 3.0 seconds at 60Hz
  for (let s = 0; s < steps; s++) {
    world.step();
  }

  let maxDrift = 0;
  let sumDrift = 0;
  let maxDrop = 0;
  let maxAngleDeg = 0;
  let maxSpeed = 0;

  for (let i = 0; i < bodies.length; i++) {
    const t = bodies[i].translation();
    const r = bodies[i].rotation();
    const v = bodies[i].linvel();
    const init = initialStates[i];

    const drift = Math.hypot(t.x - init.x, t.y - init.y, t.z - init.z);
    const drop = Math.max(0, init.y - t.y);
    const angleDeg = quatAngleDeg(r, init.q);
    const speed = Math.hypot(v.x, v.y, v.z);

    if (drift > maxDrift) maxDrift = drift;
    sumDrift += drift;
    if (drop > maxDrop) maxDrop = drop;
    if (angleDeg > maxAngleDeg) maxAngleDeg = angleDeg;
    if (speed > maxSpeed) maxSpeed = speed;
  }

  const avgDrift = sumDrift / Math.max(1, bodies.length);
  world.free();

  // Hard gate: fail completely (0 overall) if blocks drift, drop, tip, or stay in motion
  const passed =
    maxDrift <= 0.16 &&
    avgDrift <= 0.06 &&
    maxDrop <= 0.12 &&
    maxAngleDeg <= 4.5 &&
    maxSpeed <= 0.25;

  if (!passed) {
    return {
      score: 0,
      passed: false,
      metrics: { maxDrift, avgDrift, maxDrop, maxAngleDeg, maxSpeed },
    };
  }

  // Diminishing-returns stability score (typical solid tower: 6.5 - 9.0 / 10)
  const instability =
    maxDrift * 8.0 + avgDrift * 18.0 + maxAngleDeg * 0.45 + maxSpeed * 6.0;
  const stabilityQuality = 1 / (1 + instability);
  const score = 10 * Math.pow(stabilityQuality, 0.85);

  return {
    score,
    passed: true,
    metrics: { maxDrift, avgDrift, maxDrop, maxAngleDeg, maxSpeed },
  };
}

// 2. Balance (30 pts) — Tall towers with high CoG, penalizing pyramids
function evaluateBalance(blocks) {
  const aabbs = blocks.map(blockWorldAabb);
  let maxY = 0;
  let totalMass = 0;
  let weightedY = 0;

  for (let i = 0; i < blocks.length; i++) {
    const m = blockMass(blocks[i]);
    totalMass += m;
    weightedY += m * blocks[i].y;
    if (aabbs[i].maxY > maxY) maxY = aabbs[i].maxY;
  }

  const cogY = weightedY / Math.max(1e-6, totalMass);
  const cogRatio = cogY / Math.max(1e-6, maxY);

  // Compare horizontal mass & span in lower third vs upper half (anti-pyramid check)
  let baseMinX = Infinity;
  let baseMaxX = -Infinity;
  let baseMinZ = Infinity;
  let baseMaxZ = -Infinity;
  let topMinX = Infinity;
  let topMaxX = -Infinity;
  let topMinZ = Infinity;
  let topMaxZ = -Infinity;
  let upperMass = 0;
  let lowerMass = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const a = aabbs[i];
    const m = blockMass(b);
    if (a.minY <= Math.max(1.2, maxY * 0.28)) {
      baseMinX = Math.min(baseMinX, a.minX);
      baseMaxX = Math.max(baseMaxX, a.maxX);
      baseMinZ = Math.min(baseMinZ, a.minZ);
      baseMaxZ = Math.max(baseMaxZ, a.maxZ);
    }
    if (b.y <= maxY * 0.38) {
      lowerMass += m;
    }
    if (b.y >= maxY * 0.5) {
      upperMass += m;
      topMinX = Math.min(topMinX, a.minX);
      topMaxX = Math.max(topMaxX, a.maxX);
      topMinZ = Math.min(topMinZ, a.minZ);
      topMaxZ = Math.max(topMaxZ, a.maxZ);
    }
  }

  const baseSpanX = Math.max(0.5, baseMaxX - baseMinX);
  const baseSpanZ = Math.max(0.5, baseMaxZ - baseMinZ);
  const baseFootprint = Math.sqrt(baseSpanX * baseSpanZ);

  const topSpanX = topMaxX > topMinX ? topMaxX - topMinX : 0;
  const topSpanZ = topMaxZ > topMinZ ? topMaxZ - topMinZ : 0;
  const topFootprint = Math.sqrt(Math.max(0, topSpanX * topSpanZ));

  const topToBaseRatio = topFootprint / Math.max(0.5, baseFootprint);
  const upperMassRatio = upperMass / Math.max(1e-6, totalMass);
  const slenderness = maxY / Math.max(0.5, baseFootprint);

  // Diminishing returns sub-scores:
  // Height (10 pts): half-point at 8.5m above 2.5m baseline
  const heightPts = 10 * dr(Math.max(0, maxY - 2.2), 7.2);

  // High Center of Gravity (11 pts): pyramid ~0.30 gets ~0, uniform ~0.50 gets ~4.7, top-heavy ~0.62 gets ~7.8
  const cogExcess = Math.max(0, cogRatio - 0.34);
  const cogPts = 11 * dr(cogExcess, 0.20);

  // Anti-pyramid upper mass + top-to-base width (6 pts)
  const upperMassPts = 3.5 * dr(Math.max(0, upperMassRatio - 0.24), 0.28);
  const flareBalancePts = 2.5 * dr(Math.max(0, topToBaseRatio - 0.55), 0.70);

  // Slenderness (3 pts): tall relative to base footprint
  const slendernessPts = 3 * dr(Math.max(0, slenderness - 0.8), 1.6);

  // Pyramid penalty multiplier if clearly pyramid-shaped (low CoG AND narrow top)
  const pyramidPenalty =
    cogRatio < 0.40 && topToBaseRatio < 0.75
      ? clamp(0.45 + (cogRatio - 0.25) * 3.0, 0.35, 1.0)
      : 1.0;

  const score = (heightPts + cogPts + upperMassPts + flareBalancePts + slendernessPts) * pyramidPenalty;

  return {
    score,
    metrics: {
      maxY,
      cogY,
      cogRatio,
      baseFootprint,
      topFootprint,
      topToBaseRatio,
      upperMassRatio,
      lowerMassRatio: lowerMass / Math.max(1e-6, totalMass),
      slenderness,
    },
  };
}

// Compute ballistic launch velocity from origin to target at fixed speed under gravity
function computeBallisticVelocity(origin, target, speed) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const horizDist = Math.hypot(dx, dz);
  const approxT = horizDist / Math.max(1, speed);
  // Lead upward to compensate for 0.5 * g * t^2 drop
  const aimedDy = dy - 0.5 * GRAVITY_Y * approxT * approxT;
  const len = Math.hypot(dx, aimedDy, dz) || 1;
  return {
    x: (dx / len) * speed,
    y: (aimedDy / len) * speed,
    z: (dz / len) * speed,
  };
}

function selectThreeSupportTargets(blocks) {
  const aabbs = blocks.map(blockWorldAabb);
  let maxY = 0;
  let sumX = 0;
  let sumZ = 0;
  for (let i = 0; i < blocks.length; i++) {
    if (aabbs[i].maxY > maxY) maxY = aabbs[i].maxY;
    sumX += blocks[i].x;
    sumZ += blocks[i].z;
  }
  const meanX = sumX / blocks.length;
  const meanZ = sumZ / blocks.length;
  const lowerCutoffY = Math.max(2.6, maxY * 0.36);

  const lowerBlocks = blocks
    .map((b, idx) => ({ b, aabb: aabbs[idx], idx }))
    .filter(({ aabb }) => aabb.minY <= lowerCutoffY * 0.55 || aabb.maxY <= lowerCutoffY);

  const pool = lowerBlocks.length >= 3 ? lowerBlocks : blocks.map((b, idx) => ({ b, aabb: aabbs[idx], idx }));

  // Leftmost lower support
  const leftSorted = [...pool].sort((p, q) => p.b.x - q.b.x || p.b.y - q.b.y);
  const leftPick = leftSorted[0];

  // Rightmost lower support (prefer distinct from left)
  const rightSorted = [...pool].sort((p, q) => q.b.x - p.b.x || p.b.y - q.b.y);
  const rightPick = rightSorted.find((p) => p.idx !== leftPick.idx) ?? rightSorted[0];

  // Center lower support (closest to meanX, prefer distinct from left & right)
  const centerSorted = [...pool].sort(
    (p, q) => Math.abs(p.b.x - meanX) - Math.abs(q.b.x - meanX) || p.b.y - q.b.y
  );
  const centerPick =
    centerSorted.find((p) => p.idx !== leftPick.idx && p.idx !== rightPick.idx) ??
    centerSorted[0];

  const toAimPoint = (pick, fallbackX) => {
    if (!pick) return { x: fallbackX, y: 1.0, z: meanZ };
    return {
      x: pick.b.x,
      y: clamp(pick.b.y, 0.55, lowerCutoffY),
      z: pick.b.z,
    };
  };

  return [
    { label: 'left', target: toAimPoint(leftPick, meanX - 2.0) },
    { label: 'right', target: toAimPoint(rightPick, meanX + 2.0) },
    { label: 'center', target: toAimPoint(centerPick, meanX) },
  ];
}

// 3. 3-Shot Collapse (35 pts) — Shoot left, right, center lower supports
function evaluateThreeShotCollapse(blocks) {
  const { world, bodies, initialStates } = createSimulationWorld(blocks);

  // Brief 0.25s settle before firing
  for (let s = 0; s < 15; s++) {
    world.step();
  }

  let totalMass = 0;
  let initialCogY = 0;
  let initMeanX = 0;
  let initMeanZ = 0;
  for (let i = 0; i < bodies.length; i++) {
    const t = bodies[i].translation();
    const m = initialStates[i].mass;
    totalMass += m;
    initialCogY += m * t.y;
    initMeanX += m * t.x;
    initMeanZ += m * t.z;
  }
  initialCogY /= Math.max(1e-6, totalMass);
  initMeanX /= Math.max(1e-6, totalMass);
  initMeanZ /= Math.max(1e-6, totalMass);

  let initSpreadSq = 0;
  for (let i = 0; i < bodies.length; i++) {
    const t = bodies[i].translation();
    const m = initialStates[i].mass;
    const dx = t.x - initMeanX;
    const dz = t.z - initMeanZ;
    initSpreadSq += m * (dx * dx + dz * dz);
  }
  const initSpreadRms = Math.sqrt(initSpreadSq / Math.max(1e-6, totalMass));

  const shots = selectThreeSupportTargets(blocks);

  const fireProjectile = (aimPoint) => {
    const vel = computeBallisticVelocity(SHOT_ORIGIN, aimPoint, PROJECTILE_SPEED);
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(SHOT_ORIGIN.x, SHOT_ORIGIN.y, SHOT_ORIGIN.z)
      .setLinvel(vel.x, vel.y, vel.z)
      .setLinearDamping(0)
      .setCcdEnabled(true);
    const pBody = world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.ball(PROJECTILE_RADIUS)
      .setDensity(PROJECTILE_DENSITY)
      .setRestitution(0.35)
      .setFriction(0.4);
    world.createCollider(colDesc, pBody);
  };

  for (let i = 0; i < shots.length; i++) {
    fireProjectile(shots[i].target);
    const waitSteps = i < shots.length - 1 ? 84 : 240; // 1.4s between shots, 4.0s settle after 3rd
    for (let s = 0; s < waitSteps; s++) {
      world.step();
    }
  }

  let knockedCount = 0;
  let finalCogY = 0;
  let finalSpreadSq = 0;

  for (let i = 0; i < bodies.length; i++) {
    const t = bodies[i].translation();
    const r = bodies[i].rotation();
    const init = initialStates[i];
    const m = init.mass;

    const disp = Math.hypot(t.x - init.x, t.y - init.y, t.z - init.z);
    const drop = Math.max(0, init.y - t.y);
    const angleDeg = quatAngleDeg(r, init.q);

    if (disp > 1.15 || angleDeg > 28 || drop > 0.75) {
      knockedCount++;
    }

    finalCogY += m * Math.max(0, t.y);
    const dx = t.x - initMeanX;
    const dz = t.z - initMeanZ;
    finalSpreadSq += m * (dx * dx + dz * dz);
  }

  finalCogY /= Math.max(1e-6, totalMass);
  const finalSpreadRms = Math.sqrt(finalSpreadSq / Math.max(1e-6, totalMass));
  world.free();

  const knockedFraction = knockedCount / Math.max(1, bodies.length);
  const cogDropFraction = clamp(
    (initialCogY - finalCogY) / Math.max(0.8, initialCogY - 0.45),
    0,
    1
  );
  const scatterGain = Math.max(0, finalSpreadRms - initSpreadRms);

  // Diminishing returns across knockdown (15), CoG drop (12), and wide scatter (8)
  const knockdownPts = 15 * dr(knockedFraction, 0.36);
  const cogDropPts = 12 * dr(cogDropFraction, 0.38);
  const scatterPts = 8 * dr(scatterGain, 2.4);

  return {
    score: knockdownPts + cogDropPts + scatterPts,
    metrics: {
      knockedCount,
      totalBlocks: bodies.length,
      knockedFraction,
      initialCogY,
      finalCogY,
      cogDropFraction,
      initSpreadRms,
      finalSpreadRms,
      scatterGain,
      shots,
    },
  };
}

// 4. Architecture (25 pts) — Arches, overhangs, flare-outs, varied angles, asymmetry
function evaluateArchitecture(blocks) {
  const aabbs = blocks.map(blockWorldAabb);

  // Helper: find supporting blocks directly underneath block i
  const getSupportsFor = (i) => {
    const a = aabbs[i];
    const supports = [];
    for (let j = 0; j < blocks.length; j++) {
      if (i === j) continue;
      const b = aabbs[j];
      const vGap = a.minY - b.maxY;
      if (vGap < -0.15 || vGap > 0.18) continue;
      const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
      if (overlapX > 0.06 && overlapZ > 0.06) {
        supports.push(j);
      }
    }
    return supports;
  };

  // (a) Arches / Spanning lintels (6 pts):
  // Horizontal beam resting on >= 2 separated supports with clear open span under beam center
  let archCount = 0;
  let totalArchSpan = 0;

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const a = aabbs[i];
    const horizLen = Math.max(a.maxX - a.minX, a.maxZ - a.minZ);
    const height = a.maxY - a.minY;
    if (horizLen < Math.max(1.6, height * 1.45)) continue;
    if (a.minY < 0.7) continue;

    const supports = getSupportsFor(i);
    if (supports.length < 2) continue;

    // Max pairwise horizontal distance between support centers
    let maxSupportDist = 0;
    for (let p = 0; p < supports.length; p++) {
      for (let q = p + 1; q < supports.length; q++) {
        const s1 = blocks[supports[p]];
        const s2 = blocks[supports[q]];
        const d = Math.hypot(s1.x - s2.x, s1.z - s2.z);
        if (d > maxSupportDist) maxSupportDist = d;
      }
    }

    // Check open gap directly beneath the beam's horizontal center
    const hasCenterSupport = supports.some((sIdx) => {
      const sa = aabbs[sIdx];
      return (
        b.x >= sa.minX - 0.12 &&
        b.x <= sa.maxX + 0.12 &&
        b.z >= sa.minZ - 0.12 &&
        b.z <= sa.maxZ + 0.12
      );
    });

    if (maxSupportDist >= 1.1 && !hasCenterSupport) {
      archCount++;
      totalArchSpan += maxSupportDist;
    }
  }
  const archPts = 6 * dr(archCount + totalArchSpan * 0.25, 4.2);

  // (b) Overhangs / Cantilevers (5.5 pts):
  // Elevated block whose horizontal extent protrudes notably beyond the combined hull of its supports
  let overhangScoreSum = 0;
  let overhangBlocks = 0;

  for (let i = 0; i < blocks.length; i++) {
    const a = aabbs[i];
    if (a.minY < 0.9) continue;
    const supports = getSupportsFor(i);
    if (supports.length === 0) continue;

    let supMinX = Infinity;
    let supMaxX = -Infinity;
    let supMinZ = Infinity;
    let supMaxZ = -Infinity;
    for (const sIdx of supports) {
      const sa = aabbs[sIdx];
      supMinX = Math.min(supMinX, sa.minX);
      supMaxX = Math.max(supMaxX, sa.maxX);
      supMinZ = Math.min(supMinZ, sa.minZ);
      supMaxZ = Math.max(supMaxZ, sa.maxZ);
    }

    const protrude = Math.max(
      0,
      supMinX - a.minX,
      a.maxX - supMaxX,
      supMinZ - a.minZ,
      a.maxZ - supMaxZ
    );
    if (protrude > 0.32) {
      overhangBlocks++;
      overhangScoreSum += protrude;
    }
  }
  const overhangPts = 5.5 * dr(overhangScoreSum, 3.8);

  // (c) Flare-outs (5 pts):
  // Upper horizontal slices expanding wider than a narrower slice below them
  let maxY = 0;
  for (const a of aabbs) {
    if (a.maxY > maxY) maxY = a.maxY;
  }
  const sliceCount = Math.max(4, Math.min(8, Math.round(maxY / 1.6)));
  const sliceSpans = [];
  for (let s = 0; s < sliceCount; s++) {
    const yLo = (s / sliceCount) * maxY;
    const yHi = ((s + 1) / sliceCount) * maxY;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let count = 0;
    for (const a of aabbs) {
      if (a.maxY > yLo && a.minY < yHi) {
        minX = Math.min(minX, a.minX);
        maxX = Math.max(maxX, a.maxX);
        minZ = Math.min(minZ, a.minZ);
        maxZ = Math.max(maxZ, a.maxZ);
        count++;
      }
    }
    sliceSpans.push(count > 0 ? Math.max(maxX - minX, maxZ - minZ) : 0);
  }

  let maxFlareGain = 0;
  let cumulativeFlare = 0;
  for (let upper = 1; upper < sliceSpans.length; upper++) {
    if (sliceSpans[upper] <= 0) continue;
    let minLower = Infinity;
    for (let lower = 0; lower < upper; lower++) {
      if (sliceSpans[lower] > 0 && sliceSpans[lower] < minLower) {
        minLower = sliceSpans[lower];
      }
    }
    if (minLower < Infinity && sliceSpans[upper] > minLower + 0.35) {
      const gain = sliceSpans[upper] - minLower;
      if (gain > maxFlareGain) maxFlareGain = gain;
      cumulativeFlare += gain;
    }
  }
  const flarePts = 5 * dr(maxFlareGain + cumulativeFlare * 0.25, 3.2);

  // (d) Varied Angles (4.5 pts):
  // Distinct non-orthogonal yaw/tilt angles (mod 90 deg) plus count of angled blocks
  const angleBuckets = new Set();
  let angledBlockCount = 0;
  for (const b of blocks) {
    const ryDeg = Math.abs((((b.rotY ?? 0) * 180) / Math.PI) % 90);
    const rxDeg = Math.abs(((b.rotX ?? 0) * 180) / Math.PI);
    const rzDeg = Math.abs(((b.rotZ ?? 0) * 180) / Math.PI);
    const normYaw = Math.min(ryDeg, 90 - ryDeg); // distance from 0/90 axis-aligned
    if (normYaw >= 8 || rxDeg >= 5 || rzDeg >= 5) {
      angledBlockCount++;
      angleBuckets.add(`${Math.round(normYaw / 10)}_${Math.round((rxDeg + rzDeg) / 5)}`);
    }
  }
  const angledFrac = angledBlockCount / Math.max(1, blocks.length);
  const anglePts = 4.5 * dr(angleBuckets.size * 0.8 + angledFrac * 2.5, 2.8);

  // (e) Asymmetry (4 pts):
  // Measure intentional X-mirror deviation around tower meanX (prevents trivial off-center shift)
  let sumX = 0;
  for (const b of blocks) sumX += b.x;
  const meanX = sumX / Math.max(1, blocks.length);

  let asymDistSum = 0;
  for (let i = 0; i < blocks.length; i++) {
    const bi = blocks[i];
    const mx = 2 * meanX - bi.x;
    let bestMatch = Infinity;
    for (let j = 0; j < blocks.length; j++) {
      const bj = blocks[j];
      const d =
        Math.hypot(bj.x - mx, bj.y - bi.y, bj.z - bi.z) +
        0.5 * (Math.abs(bj.sx - bi.sx) + Math.abs(bj.sy - bi.sy) + Math.abs(bj.sz - bi.sz));
      if (d < bestMatch) bestMatch = d;
    }
    asymDistSum += Math.min(bestMatch, 3.5);
  }
  const avgAsym = asymDistSum / Math.max(1, blocks.length);
  const asymPts = 4 * dr(Math.max(0, avgAsym - 0.12), 1.15);

  // Bonus variety: multiple material types & sizes subtly reinforce architectural richness
  return {
    score: archPts + overhangPts + flarePts + anglePts + asymPts,
    metrics: {
      archCount,
      totalArchSpan,
      overhangBlocks,
      overhangScoreSum,
      maxFlareGain,
      angledBlockCount,
      distinctAngleBuckets: angleBuckets.size,
      avgAsym,
      breakdown: {
        archPts,
        overhangPts,
        flarePts,
        anglePts,
        asymPts,
      },
    },
  };
}

export async function evaluateTower(tower) {
  await RAPIER.init();

  const validationErrors = validateTower(tower);
  if (validationErrors.length > 0) {
    return {
      name: tower?.name ?? 'Unknown',
      totalScore: 0,
      passedStability: false,
      validationErrors,
      categories: {
        standsStill: { score: 0, max: 10 },
        balance: { score: 0, max: 30 },
        threeShotCollapse: { score: 0, max: 35 },
        architecture: { score: 0, max: 25 },
      },
    };
  }

  const stands = evaluateStandsStill(tower.blocks);
  const balance = evaluateBalance(tower.blocks);
  const collapse = evaluateThreeShotCollapse(tower.blocks);
  const arch = evaluateArchitecture(tower.blocks);

  const rawTotal = stands.score + balance.score + collapse.score + arch.score;
  // Hard gate: 0 overall if blocks drift or tip during 3s standstill
  const totalScore = stands.passed ? Number(rawTotal.toFixed(2)) : 0;

  return {
    name: tower.name ?? 'Unnamed Tower',
    blockCount: tower.blocks.length,
    totalScore,
    passedStability: stands.passed,
    validationErrors: [],
    categories: {
      standsStill: {
        score: Number(stands.score.toFixed(2)),
        max: 10,
        metrics: stands.metrics,
      },
      balance: {
        score: Number(balance.score.toFixed(2)),
        max: 30,
        metrics: balance.metrics,
      },
      threeShotCollapse: {
        score: Number(collapse.score.toFixed(2)),
        max: 35,
        metrics: collapse.metrics,
      },
      architecture: {
        score: Number(arch.score.toFixed(2)),
        max: 25,
        metrics: arch.metrics,
      },
    },
  };
}

async function main() {
  const args = process.argv.slice(2);
  const jsonMode = args.includes('--json');
  const targetArg = args.find((a) => !a.startsWith('--'));

  if (!targetArg) {
    console.error('Usage: node eval_tower.mjs <path-to-tower-module> [--json]');
    process.exit(1);
  }

  const resolved = path.resolve(process.cwd(), targetArg);
  const mod = await import(pathToFileURL(resolved).href);
  const tower = mod.BOSS_TOWER ?? mod.default;

  const result = await evaluateTower(tower);

  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`\n=== Boss Tower Evaluation: ${result.name} ===`);
  if (result.validationErrors.length > 0) {
    console.log('VALIDATION FAILED:');
    for (const err of result.validationErrors) {
      console.log(`  - ${err}`);
    }
    console.log('TOTAL SCORE: 0.00 / 100\n');
    return;
  }

  const c = result.categories;
  console.log(`Blocks: ${result.blockCount}`);
  console.log(
    `1. Stands still    : ${c.standsStill.score.toFixed(2).padStart(5)} / ${c.standsStill.max}  ` +
      `[${result.passedStability ? 'PASS' : 'FAIL -> 0 OVERALL'}] ` +
      `(maxDrift=${c.standsStill.metrics.maxDrift.toFixed(4)}m, maxAngle=${c.standsStill.metrics.maxAngleDeg.toFixed(2)}°)`
  );
  console.log(
    `2. Balance         : ${c.balance.score.toFixed(2).padStart(5)} / ${c.balance.max}  ` +
      `(height=${c.balance.metrics.maxY.toFixed(2)}m, CoG=${c.balance.metrics.cogY.toFixed(2)}m [${(c.balance.metrics.cogRatio * 100).toFixed(1)}%], top/base=${c.balance.metrics.topToBaseRatio.toFixed(2)})`
  );
  console.log(
    `3. 3-shot collapse : ${c.threeShotCollapse.score.toFixed(2).padStart(5)} / ${c.threeShotCollapse.max}  ` +
      `(knocked=${c.threeShotCollapse.metrics.knockedCount}/${c.threeShotCollapse.metrics.totalBlocks} [${(c.threeShotCollapse.metrics.knockedFraction * 100).toFixed(0)}%], CoG drop=${(c.threeShotCollapse.metrics.cogDropFraction * 100).toFixed(0)}%, scatter=+${c.threeShotCollapse.metrics.scatterGain.toFixed(2)}m)`
  );
  const ab = c.architecture.metrics.breakdown;
  console.log(
    `4. Architecture    : ${c.architecture.score.toFixed(2).padStart(5)} / ${c.architecture.max}  ` +
      `(arches=${ab.archPts.toFixed(1)}[${c.architecture.metrics.archCount}], overhangs=${ab.overhangPts.toFixed(1)}[${c.architecture.metrics.overhangBlocks}], flare=${ab.flarePts.toFixed(1)}, angles=${ab.anglePts.toFixed(1)}[${c.architecture.metrics.angledBlockCount}], asym=${ab.asymPts.toFixed(1)})`
  );
  console.log(`----------------------------------------------`);
  console.log(`TOTAL SCORE        : ${result.totalScore.toFixed(2)} / 100\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
