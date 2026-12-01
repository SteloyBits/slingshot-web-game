import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { BOSS_TOWER } from './bossTower';
import { BossTowerDefinition, TOWER_MATERIALS, TowerMaterial } from './bossTowerTypes';

/** The tower stands on a raised stone plinth whose contact physics match eval_tower.mjs's ground. */
const PLINTH_HEIGHT = 0.3;
const PLINTH_MARGIN = 1.6;

/** Same knockdown criteria as eval_tower.mjs's 3-shot collapse category. */
const KNOCK_DISPLACEMENT = 1.15;
const KNOCK_ANGLE_DEG = 28;
const KNOCK_DROP = 0.75;

interface BossBlock {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  halfExtents: THREE.Vector3;
  initialPos: THREE.Vector3;
  initialQuat: THREE.Quaternion;
  knocked: boolean;
}

function getSafeMaterialPhysics(kind: TowerMaterial) {
  return Object.hasOwn(TOWER_MATERIALS, kind) ? TOWER_MATERIALS[kind] : TOWER_MATERIALS.stone;
}

export class BossTower {
  public readonly definition: BossTowerDefinition;
  private readonly group = new THREE.Group();
  private readonly blocks: BossBlock[] = [];
  private readonly plinthBody: RAPIER.RigidBody;
  private readonly plinthMat: THREE.MeshStandardMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials = new Map<TowerMaterial, THREE.MeshStandardMaterial>();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpInvQuat = new THREE.Quaternion();
  private readonly tmpLocalA = new THREE.Vector3();
  private readonly tmpLocalB = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private knockedCount = 0;
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World,
    definition: BossTowerDefinition = BOSS_TOWER
  ) {
    this.definition = definition;

    // Footprint for the plinth
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const b of definition.blocks) {
      const r = Math.hypot(b.sx, b.sz) * 0.5;
      minX = Math.min(minX, b.x - r);
      maxX = Math.max(maxX, b.x + r);
      minZ = Math.min(minZ, b.z - r);
      maxZ = Math.max(maxZ, b.z + r);
    }
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const hx = (maxX - minX) / 2 + PLINTH_MARGIN;
    const hz = (maxZ - minZ) / 2 + PLINTH_MARGIN;

    const plinthGeo = new THREE.BoxGeometry(hx * 2, PLINTH_HEIGHT, hz * 2);
    this.geometries.push(plinthGeo);
    this.plinthMat = new THREE.MeshStandardMaterial({ color: 0x5b6472, roughness: 0.92, metalness: 0.05 });
    const plinthMesh = new THREE.Mesh(plinthGeo, this.plinthMat);
    plinthMesh.position.set(cx, PLINTH_HEIGHT / 2, cz);
    plinthMesh.receiveShadow = true;
    this.group.add(plinthMesh);

    this.plinthBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(cx, PLINTH_HEIGHT / 2, cz)
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, PLINTH_HEIGHT / 2, hz).setFriction(0.8).setRestitution(0.2),
      this.plinthBody
    );

    // Dynamic tower blocks with the same material physics and damping as eval_tower.mjs
    for (const b of definition.blocks) {
      const phys = getSafeMaterialPhysics(b.material);
      const euler = new THREE.Euler(b.rotX ?? 0, b.rotY ?? 0, b.rotZ ?? 0, 'XYZ');
      const quat = new THREE.Quaternion().setFromEuler(euler);
      const pos = new THREE.Vector3(b.x, b.y + PLINTH_HEIGHT, b.z);

      const geo = new THREE.BoxGeometry(b.sx, b.sy, b.sz);
      this.geometries.push(geo);
      const mesh = new THREE.Mesh(geo, this.getMaterial(b.material));
      mesh.position.copy(pos);
      mesh.quaternion.copy(quat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
          .setLinearDamping(0.08)
          .setAngularDamping(0.12)
      );
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(b.sx / 2, b.sy / 2, b.sz / 2)
          .setDensity(phys.density)
          .setFriction(phys.friction)
          .setRestitution(phys.restitution),
        body
      );

      this.blocks.push({
        mesh,
        body,
        halfExtents: new THREE.Vector3(b.sx * 0.5, b.sy * 0.5, b.sz * 0.5),
        initialPos: pos,
        initialQuat: quat,
        knocked: false,
      });
    }

    scene.add(this.group);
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

  /** Tests a trajectory segment [a, b] against all live boss blocks (expanded by projectile radius). */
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

  /** Sync meshes to physics and count newly knocked blocks. Returns how many were knocked this call. */
  public update(): number {
    let newlyKnocked = 0;
    for (const blk of this.blocks) {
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
    return newlyKnocked;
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
    this.blocks.length = 0;
  }
}
