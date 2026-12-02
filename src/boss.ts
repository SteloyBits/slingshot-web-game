import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { BOSS_TOWER } from './bossTower';
import { BossTowerDefinition, TOWER_MATERIALS, TowerMaterial } from './bossTowerTypes';

/** The tower stands on a raised stone plinth whose contact physics match eval_tower.mjs's ground. */
const PLINTH_HEIGHT = 0.3;
const PLINTH_MARGIN = 1.6;

/** Knockdown criteria for counting toppled blocks. */
const KNOCK_DISPLACEMENT = 1.15;
const KNOCK_ANGLE_DEG = 28;
const KNOCK_DROP = 0.75;

/** Minimum projectile speed (m/s) required to strain rigid footings (prevents 0%-charge spam clicks). */
const MIN_BARRAGE_IMPACT_SPEED = 27.0;
/** Seconds after a footing hit before foundation strain rapidly re-stabilizes back to 0. */
const BARRAGE_HOLD_WINDOW_SEC = 2.15;
/** Strain stacks drained per second once outside the barrage window. */
const BARRAGE_DECAY_PER_SEC = 2.4;

export interface BossUpdateResult {
  newlyKnocked: number;
  foundationStabilized: boolean;
}

export type BaseHitOutcome = 'none' | 'too-weak' | 'strained' | 'shattered';

interface BossBlock {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  halfExtents: THREE.Vector3;
  initialPos: THREE.Vector3;
  initialQuat: THREE.Quaternion;
  isFooting: boolean;
  isFragileTop: boolean;
  knocked: boolean;
}

function getSafeMaterialPhysics(kind: TowerMaterial) {
  return Object.hasOwn(TOWER_MATERIALS, kind) ? TOWER_MATERIALS[kind] : TOWER_MATERIALS.stone;
}

export class BossTower {
  public readonly definition: BossTowerDefinition;
  private readonly group = new THREE.Group();
  private readonly blocks: BossBlock[] = [];
  private readonly colliderToBlock = new Map<number, BossBlock>();
  private readonly anchorClamps: THREE.Mesh[] = [];
  private readonly plinthBody: RAPIER.RigidBody;
  private readonly plinthMat: THREE.MeshStandardMaterial;
  private readonly footingMat: THREE.MeshStandardMaterial;
  private readonly clampMat: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials = new Map<TowerMaterial, THREE.MeshStandardMaterial>();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpInvQuat = new THREE.Quaternion();
  private readonly tmpLocalA = new THREE.Vector3();
  private readonly tmpLocalB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private readonly maxY: number;
  private readonly barrageRequired: number;
  private barrageStrain = 0;
  private timeSinceBaseHit = 999;
  private foundationBroken = false;
  private hadStrainBeforeDecay = false;
  private tremorTimer = 0;
  private tremorPhase = 0;

  private knockedCount = 0;
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    definition: BossTowerDefinition = BOSS_TOWER
  ) {
    this.definition = definition;
    this.barrageRequired = Math.max(3, definition.barrageHitsRequired ?? 6);

    // Footprint & height for plinth and tier thresholds
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let maxRawTopY = 0;
    for (const b of definition.blocks) {
      const r = Math.hypot(b.sx, b.sz) * 0.5;
      minX = Math.min(minX, b.x - r);
      maxX = Math.max(maxX, b.x + r);
      minZ = Math.min(minZ, b.z - r);
      maxZ = Math.max(maxZ, b.z + r);
      maxRawTopY = Math.max(maxRawTopY, b.y + b.sy * 0.5);
    }
    this.maxY = maxRawTopY + PLINTH_HEIGHT;

    const footingCutoffY = definition.footingMaxY ?? maxRawTopY * 0.28;
    const fragileCutoffY = definition.fragileMinY ?? maxRawTopY * 0.62;

    this.footingMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.72,
      metalness: 0.35,
      emissive: 0xd97706,
      emissiveIntensity: 0,
    });
    this.clampMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.88,
    });

    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const hx = (maxX - minX) / 2 + PLINTH_MARGIN;
    const hz = (maxZ - minZ) / 2 + PLINTH_MARGIN;

    const plinthGeo = new THREE.BoxGeometry(hx * 2, PLINTH_HEIGHT, hz * 2);
    this.geometries.push(plinthGeo);
    this.plinthMat = new THREE.MeshStandardMaterial({
      color: 0x5b6472,
      roughness: 0.92,
      metalness: 0.05,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, this.plinthMat);
    plinthMesh.position.set(cx, PLINTH_HEIGHT / 2, cz);
    plinthMesh.receiveShadow = true;
    this.group.add(plinthMesh);

    this.plinthBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(cx, PLINTH_HEIGHT / 2, cz)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, PLINTH_HEIGHT / 2, hz).setFriction(0.82).setRestitution(0.18),
      this.plinthBody
    );

    const clampGeo = new THREE.BoxGeometry(1, 0.34, 1);
    this.geometries.push(clampGeo);

    for (const b of definition.blocks) {
      const phys = getSafeMaterialPhysics(b.material);
      const yBottomRaw = b.y - b.sy * 0.5;
      const isFooting = yBottomRaw < footingCutoffY;
      const isFragileTop = !isFooting && (Boolean(b.fragile) || yBottomRaw >= fragileCutoffY);

      const euler = new THREE.Euler(b.rotX ?? 0, b.rotY ?? 0, b.rotZ ?? 0, 'XYZ');
      const quat = new THREE.Quaternion().setFromEuler(euler);
      const pos = new THREE.Vector3(b.x, b.y + PLINTH_HEIGHT, b.z);

      const geo = new THREE.BoxGeometry(b.sx, b.sy, b.sz);
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, isFooting ? this.footingMat : this.getMaterial(b.material));
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      // Visual iron anchor boot on ground-touching footing columns while rooted
      if (isFooting && yBottomRaw <= 0.05) {
        const boot = new THREE.Mesh(clampGeo, this.clampMat);
        boot.scale.set(b.sx + 0.26, 1, b.sz + 0.26);
        boot.position.set(b.x, PLINTH_HEIGHT + 0.17, b.z);
        boot.castShadow = true;
        this.group.add(boot);
        this.anchorClamps.push(boot);
      }

      // Footings start KinematicPositionBased (rigidly rooted to ground until barrage overload!);
      // Mid-tiers are sturdy dynamic masonry; Top stackings are low-friction fragile dynamic pieces.
      const bodyDesc = isFooting
        ? RAPIER.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(pos.x, pos.y, pos.z)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        : RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(pos.x, pos.y, pos.z)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
            .setLinearDamping(isFragileTop ? 0.02 : 0.14)
            .setAngularDamping(isFragileTop ? 0.03 : 0.18);

      const body = world.createRigidBody(bodyDesc);

      const density = isFragileTop ? phys.density * 0.8 : phys.density * 1.15;
      const friction = isFooting ? 0.85 : isFragileTop ? phys.friction * 0.78 : Math.max(phys.friction, 0.8);
      const restitution = isFooting ? 0.42 : isFragileTop ? 0.24 : 0.12;

      const colDesc = RAPIER.ColliderDesc.cuboid(b.sx / 2, b.sy / 2, b.sz / 2)
        .setDensity(density)
        .setFriction(friction)
        .setRestitution(restitution);
      if (isFooting) {
        colDesc.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      }
      const collider = world.createCollider(colDesc, body);

      const blk: BossBlock = {
        mesh,
        body,
        collider,
        halfExtents: new THREE.Vector3(b.sx * 0.5, b.sy * 0.5, b.sz * 0.5),
        initialPos: pos,
        initialQuat: quat,
        isFooting,
        isFragileTop,
        knocked: false,
      };
      this.blocks.push(blk);
      this.colliderToBlock.set(collider.handle, blk);
    }

    scene.add(this.group);
  }

  public getTowerHeight(): number {
    return this.maxY;
  }

  public isFoundationBroken(): boolean {
    return this.foundationBroken;
  }

  public getBarrageStrainFraction(): number {
    if (this.foundationBroken) return 1;
    return THREE.MathUtils.clamp(this.barrageStrain / this.barrageRequired, 0, 1);
  }

  public getBarrageText(): string {
    if (this.foundationBroken) return 'UNROOTED!';
    const hits = Math.min(this.barrageRequired, Math.floor(this.barrageStrain + 0.01));
    return `${hits} / ${this.barrageRequired} HITS`;
  }

  public isFootingCollider(handle: number): boolean {
    const blk = this.colliderToBlock.get(handle);
    return Boolean(blk && blk.isFooting);
  }

  /**
   * Called when a projectile strikes a rigid footing block.
   * Shakes loose fragile top stackings while keeping the base rooted until a rapid barrage lands!
   */
  public registerBaseImpact(impactPoint: THREE.Vector3, impactSpeed: number): BaseHitOutcome {
    if (this.disposed || this.foundationBroken) return 'none';

    // Weak taps only cause a subtle visual shudder without dislodging blocks or building strain
    if (impactSpeed < MIN_BARRAGE_IMPACT_SPEED) {
      this.tremorTimer = 0.22;
      return 'too-weak';
    }

    this.timeSinceBaseHit = 0;
    this.barrageStrain = Math.min(this.barrageRequired, this.barrageStrain + 1);
    this.hadStrainBeforeDecay = true;
    this.triggerBaseTremor();

    if (this.barrageStrain >= this.barrageRequired) {
      this.unrootFoundation(impactPoint);
      return 'shattered';
    }

    return 'strained';
  }

  private triggerBaseTremor(): void {
    this.tremorTimer = 0.42;

    // Select remaining fragile upper stackings (highest & outermost first) so each base hit
    // shakes off a cluster of loose roof ornaments while the tower core remains standing!
    const candidates = this.blocks.filter((blk) => !blk.isFooting && blk.isFragileTop && !blk.knocked);
    candidates.sort(
      (a, b) =>
        b.mesh.position.y + Math.abs(b.mesh.position.x) * 0.6 -
        (a.mesh.position.y + Math.abs(a.mesh.position.x) * 0.6)
    );

    const shakeBatch = Math.min(candidates.length, Math.max(4, Math.ceil(candidates.length * 0.55)));
    for (let i = 0; i < shakeBatch; i++) {
      const blk = candidates[i];
      const heightRatio = THREE.MathUtils.clamp(blk.mesh.position.y / Math.max(1, this.maxY), 0, 1);
      const radialX = blk.mesh.position.x;
      const outwardSign = Math.abs(radialX) > 0.8 ? Math.sign(radialX) : i % 2 === 0 ? 1 : -1;
      const mass = Math.max(0.15, blk.body.mass());
      const jolt = mass * (1.5 + heightRatio * 2.1);

      blk.body.applyImpulse(
        {
          x: (outwardSign * 0.85 + (Math.random() - 0.5) * 0.4) * jolt,
          y: (0.48 + Math.random() * 0.3) * jolt,
          z: (Math.random() - 0.5) * 0.85 * jolt,
        },
        true
      );
    }
  }

  private unrootFoundation(impactPoint: THREE.Vector3): void {
    this.foundationBroken = true;
    this.barrageStrain = this.barrageRequired;
    this.tremorTimer = 0;
    this.footingMat.color.setHex(0x78716c);
    this.footingMat.emissiveIntensity = 0.15;

    // Hide visual ground anchor clamps
    for (const clamp of this.anchorClamps) {
      clamp.visible = false;
    }

    // Convert all rigid footing blocks into live Dynamic bodies and kick the struck base!
    for (const blk of this.blocks) {
      if (blk.isFooting) {
        blk.body.setTranslation(
          { x: blk.initialPos.x, y: blk.initialPos.y, z: blk.initialPos.z },
          true
        );
        blk.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        blk.body.setLinearDamping(0.06);
        blk.body.setAngularDamping(0.08);
        blk.body.wakeUp();

        const dist = blk.initialPos.distanceTo(impactPoint);
        if (dist < 6.5) {
          const mass = Math.max(0.5, blk.body.mass());
          const pushDirX = blk.initialPos.x - impactPoint.x;
          const pushZ = -1.0;
          const falloff = 1 - dist / 6.5;
          blk.body.applyImpulse(
            {
              x: Math.sign(pushDirX || 1) * mass * 7.5 * falloff,
              y: mass * 2.2 * falloff,
              z: pushZ * mass * 11.5 * falloff,
            },
            true
          );
        }
      } else {
        blk.body.wakeUp();
      }
    }
  }

  private getMaterial(kind: TowerMaterial): THREE.MeshStandardMaterial {
    const safeKind: TowerMaterial = Object.hasOwn(TOWER_MATERIALS, kind) ? kind : 'stone';
    let mat = this.materials.get(safeKind);
    if (!mat) {
      const p = TOWER_MATERIALS[safeKind];
      mat = new THREE.MeshStandardMaterial({
        color: p.color,
        roughness: p.roughness,
        metalness: p.metalness,
      });
      this.materials.set(safeKind, mat);
    }
    return mat;
  }

  /** Tests a trajectory segment [a, b] against all boss blocks (expanded by projectile radius). */
  public findSegmentHit(a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.Vector3 | null {
    if (this.disposed) return null;

    let bestT = Infinity;
    for (const blk of this.blocks) {
      const pos = blk.mesh.position;
      this.tmpInvQuat.copy(blk.mesh.quaternion).invert();

      this.tmpLocalA.copy(a).sub(pos).applyQuaternion(this.tmpInvQuat);
      this.tmpLocalB.copy(b).sub(pos).applyQuaternion(this.tmpInvQuat);
      this.tmpDir.subVectors(this.tmpLocalB, this.tmpLocalA);

      const hx = blk.halfExtents.x + radius;
      const hy = blk.halfExtents.y + radius;
      const hz = blk.halfExtents.z + radius;

      let tMin = 0;
      let tMax = 1;
      const axes: Array<[number, number, number]> = [
        [this.tmpLocalA.x, this.tmpDir.x, hx],
        [this.tmpLocalA.y, this.tmpDir.y, hy],
        [this.tmpLocalA.z, this.tmpDir.z, hz],
      ];

      let hit = true;
      for (const [orig, dir, half] of axes) {
        if (Math.abs(dir) < 1e-6) {
          if (orig < -half || orig > half) {
            hit = false;
            break;
          }
        } else {
          let t1 = (-half - orig) / dir;
          let t2 = (half - orig) / dir;
          if (t1 > t2) {
            const swap = t1;
            t1 = t2;
            t2 = swap;
          }
          tMin = Math.max(tMin, t1);
          tMax = Math.min(tMax, t2);
          if (tMin > tMax) {
            hit = false;
            break;
          }
        }
      }

      if (hit && tMin >= 0 && tMin <= 1 && tMin < bestT) {
        bestT = tMin;
      }
    }

    if (bestT <= 1) {
      return a.clone().lerp(b, bestT);
    }
    return null;
  }

  /** Sync meshes, vibrate rooted footings during tremors, decay barrage strain if idle, and count knockdowns. */
  public update(dt = 1 / 60): BossUpdateResult {
    let foundationStabilized = false;

    if (!this.foundationBroken) {
      this.timeSinceBaseHit += dt;
      if (this.barrageStrain > 0 && this.timeSinceBaseHit > BARRAGE_HOLD_WINDOW_SEC) {
        this.barrageStrain = Math.max(0, this.barrageStrain - BARRAGE_DECAY_PER_SEC * dt);
        if (this.barrageStrain === 0 && this.hadStrainBeforeDecay) {
          this.hadStrainBeforeDecay = false;
          foundationStabilized = true;
        }
      }

      const strainFrac = this.getBarrageStrainFraction();
      this.footingMat.emissive.setRGB(
        0.85 + strainFrac * 0.15,
        0.35 - strainFrac * 0.22,
        0.04
      );
      this.footingMat.emissiveIntensity = strainFrac * 0.85;
    }

    // Damped kinematic shudder on rooted footings when struck
    let shakeOffsetX = 0;
    let shakeOffsetZ = 0;
    if (!this.foundationBroken && this.tremorTimer > 0) {
      this.tremorTimer = Math.max(0, this.tremorTimer - dt);
      this.tremorPhase += dt * 52;
      const env = this.tremorTimer / 0.42;
      shakeOffsetX = Math.sin(this.tremorPhase) * 0.055 * env;
      shakeOffsetZ = Math.cos(this.tremorPhase * 1.3) * 0.035 * env;
    }

    let newlyKnocked = 0;
    for (const blk of this.blocks) {
      if (blk.isFooting && !this.foundationBroken) {
        // Shudder the footing mesh visually while keeping the kinematic support collider rock-steady
        blk.mesh.position.set(
          blk.initialPos.x + shakeOffsetX,
          blk.initialPos.y,
          blk.initialPos.z + shakeOffsetZ
        );
        continue;
      }

      const t = blk.body.translation();
      const r = blk.body.rotation();
      blk.mesh.position.set(t.x, t.y, t.z);
      blk.mesh.quaternion.set(r.x, r.y, r.z, r.w);

      if (blk.knocked) continue;
      const disp = blk.mesh.position.distanceTo(blk.initialPos);
      const drop = Math.max(0, blk.initialPos.y - t.y);
      this.tmpQuat.set(r.x, r.y, r.z, r.w);
      const angleDeg = THREE.MathUtils.radToDeg(this.tmpQuat.angleTo(blk.initialQuat));

      if (disp > KNOCK_DISPLACEMENT || angleDeg > KNOCK_ANGLE_DEG || drop > KNOCK_DROP) {
        blk.knocked = true;
        this.knockedCount++;
        newlyKnocked++;
      }
    }

    return { newlyKnocked, foundationStabilized };
  }

  public getKnockedFraction(): number {
    return this.knockedCount / Math.max(1, this.blocks.length);
  }

  public getBlockCount(): number {
    return this.blocks.length;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const blk of this.blocks) {
      this.world.removeRigidBody(blk.body);
    }
    this.world.removeRigidBody(this.plinthBody);
    this.scene.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.plinthMat.dispose();
    this.footingMat.dispose();
    this.clampMat.dispose();
    this.colliderToBlock.clear();
    this.anchorClamps.length = 0;
    this.blocks.length = 0;
  }
}
