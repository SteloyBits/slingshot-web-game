import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  LevelDefinition,
  LevelTargetSpec,
  getLevelDefinition,
} from './levels';
import { TargetPreviewCollider } from './slingshot';
import {
  CLASSIC_PALETTE,
  GOLD_PALETTE,
  TEAL_PALETTE,
  TargetPalette,
  createTargetFaceTexture,
} from './textures';

export interface DiskTarget {
  id: number;
  mesh: THREE.Group;
  diskMesh: THREE.Mesh;
  standMesh: THREE.Mesh | null;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  basePosition: THREE.Vector3;
  position: THREE.Vector3;
  radius: number;
  halfThickness: number;
  points: number;
  palette: TargetPalette;
  moveAxis: 'none' | 'x' | 'y';
  moveAmplitude: number;
  moveSpeed: number;
  movePhase: number;
  wobbleTimer: number;
  wobbleDirX: number;
  wobbleDirY: number;
  destroyed: boolean;
}

export class TargetManager {
  private readonly group = new THREE.Group();
  private readonly targets: DiskTarget[] = [];
  private readonly colliderToTarget = new Map<number, DiskTarget>();
  private readonly textures = new Map<TargetPalette, THREE.CanvasTexture>();
  private readonly standMaterial: THREE.MeshStandardMaterial;
  private nextId = 1;
  private elapsedTime = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: RAPIER.World
  ) {
    this.standMaterial = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.6,
      metalness: 0.45,
    });
    this.textures.set(CLASSIC_PALETTE, createTargetFaceTexture(CLASSIC_PALETTE));
    this.textures.set(GOLD_PALETTE, createTargetFaceTexture(GOLD_PALETTE));
    this.textures.set(TEAL_PALETTE, createTargetFaceTexture(TEAL_PALETTE));
    this.scene.add(this.group);
  }

  public spawnLevel(levelNumber: number): LevelDefinition {
    this.clear();
    this.elapsedTime = 0;

    const definition = getLevelDefinition(levelNumber);
    for (const spec of definition.targets) {
      this.createTarget(spec);
    }
    return definition;
  }

  private createTarget(spec: LevelTargetSpec): void {
    const halfThickness = 0.12;
    const thickness = halfThickness * 2;
    const faceTex = this.textures.get(spec.palette)!;

    const sideMat = new THREE.MeshStandardMaterial({
      color: spec.palette.edge,
      roughness: 0.5,
      metalness: 0.18,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.38,
      metalness: 0.08,
    });

    const diskGeo = new THREE.CylinderGeometry(spec.radius, spec.radius, thickness, 36);
    const diskMesh = new THREE.Mesh(diskGeo, [sideMat, faceMat, faceMat]);
    diskMesh.rotation.x = Math.PI / 2;
    diskMesh.castShadow = true;
    diskMesh.receiveShadow = true;

    const container = new THREE.Group();
    container.position.set(spec.x, spec.y, spec.z);
    container.add(diskMesh);

    // Add a slim vertical post under stationary targets to ground them visually
    let standMesh: THREE.Mesh | null = null;
    if (!spec.moveAxis || spec.moveAxis === 'none') {
      const postHeight = Math.max(0.2, spec.y - spec.radius + 0.05);
      const postGeo = new THREE.CylinderGeometry(0.065, 0.09, postHeight, 10);
      standMesh = new THREE.Mesh(postGeo, this.standMaterial);
      standMesh.position.set(0, -spec.radius - postHeight * 0.5 + 0.05, 0);
      standMesh.castShadow = true;
      standMesh.receiveShadow = true;
      container.add(standMesh);
    }

    this.group.add(container);

    // Kinematic Rapier sensor rotated +90 deg around X so cylinder faces aim along +/-Z;
    // using a sensor preserves true forward impact velocity for shatter particles without solid rebound.
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spec.x, spec.y, spec.z)
      .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cylinder(halfThickness, spec.radius)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(colliderDesc, body);

    const target: DiskTarget = {
      id: this.nextId++,
      mesh: container,
      diskMesh,
      standMesh,
      body,
      collider,
      basePosition: new THREE.Vector3(spec.x, spec.y, spec.z),
      position: new THREE.Vector3(spec.x, spec.y, spec.z),
      radius: spec.radius,
      halfThickness,
      points: spec.points,
      palette: spec.palette,
      moveAxis: spec.moveAxis ?? 'none',
      moveAmplitude: spec.moveAmplitude ?? 0,
      moveSpeed: spec.moveSpeed ?? 0,
      movePhase: spec.movePhase ?? 0,
      wobbleTimer: 0,
      wobbleDirX: 0,
      wobbleDirY: 0,
      destroyed: false,
    };

    this.targets.push(target);
    this.colliderToTarget.set(collider.handle, target);
  }

  public triggerWobble(target: DiskTarget, offsetX: number, offsetY: number): void {
    if (target.destroyed) return;
    const len = Math.hypot(offsetX, offsetY) || 1;
    target.wobbleTimer = 0.42;
    target.wobbleDirX = offsetX / len;
    target.wobbleDirY = offsetY / len;
  }

  public getDeepestTargetZ(): number {
    let deepest = -15;
    for (const t of this.targets) {
      if (!t.destroyed && t.position.z < deepest) {
        deepest = t.position.z;
      }
    }
    return deepest;
  }

  public update(dt: number): void {
    this.elapsedTime += dt;
    for (const target of this.targets) {
      if (target.destroyed) continue;

      if (target.wobbleTimer > 0) {
        target.wobbleTimer = Math.max(0, target.wobbleTimer - dt);
        const norm = target.wobbleTimer / 0.42;
        const swing = Math.sin((1 - norm) * Math.PI * 5) * norm * 0.28;
        target.diskMesh.rotation.x = Math.PI / 2 + swing * target.wobbleDirY;
        target.diskMesh.rotation.z = swing * target.wobbleDirX;
      } else if (target.diskMesh.rotation.z !== 0 || target.diskMesh.rotation.x !== Math.PI / 2) {
        target.diskMesh.rotation.x = Math.PI / 2;
        target.diskMesh.rotation.z = 0;
      }

      if (target.moveAxis === 'none') continue;

      const offset =
        Math.sin(this.elapsedTime * target.moveSpeed + target.movePhase) * target.moveAmplitude;
      const nx = target.basePosition.x + (target.moveAxis === 'x' ? offset : 0);
      const ny = target.basePosition.y + (target.moveAxis === 'y' ? offset : 0);
      const nz = target.basePosition.z;

      target.position.set(nx, ny, nz);
      target.mesh.position.set(nx, ny, nz);
      target.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    }
  }

  public getByColliderHandle(handle: number): DiskTarget | undefined {
    const target = this.colliderToTarget.get(handle);
    if (!target || target.destroyed) return undefined;
    return target;
  }

  public getActiveTargets(): DiskTarget[] {
    return this.targets.filter((t) => !t.destroyed);
  }

  public getPreviewColliders(): TargetPreviewCollider[] {
    const list: TargetPreviewCollider[] = [];
    for (const t of this.targets) {
      if (t.destroyed) continue;
      list.push({
        position: t.position,
        radius: t.radius,
        halfThickness: t.halfThickness,
      });
    }
    return list;
  }

  public getRemainingCount(): number {
    let count = 0;
    for (const t of this.targets) {
      if (!t.destroyed) count++;
    }
    return count;
  }

  public getTotalCount(): number {
    return this.targets.length;
  }

  private disposeTargetMesh(target: DiskTarget): void {
    this.group.remove(target.mesh);
    target.diskMesh.geometry.dispose();
    if (Array.isArray(target.diskMesh.material)) {
      const uniqueMats = new Set<THREE.Material>(target.diskMesh.material);
      for (const m of uniqueMats) {
        m.dispose();
      }
    }
    if (target.standMesh) {
      target.standMesh.geometry.dispose();
    }
  }

  public destroyTarget(target: DiskTarget): void {
    if (target.destroyed) return;
    target.destroyed = true;

    this.colliderToTarget.delete(target.collider.handle);
    this.world.removeRigidBody(target.body);
    this.disposeTargetMesh(target);
  }

  public clear(): void {
    for (const target of this.targets) {
      if (!target.destroyed) {
        this.colliderToTarget.delete(target.collider.handle);
        this.world.removeRigidBody(target.body);
        this.disposeTargetMesh(target);
      }
    }
    this.targets.length = 0;
    this.colliderToTarget.clear();
  }
}
