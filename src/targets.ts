import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CLASSIC_PALETTE,
  GOLD_PALETTE,
  TEAL_PALETTE,
  TargetPalette,
  createTargetFaceTexture,
} from './textures';
import { TargetPreviewCollider } from './slingshot';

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
  destroyed: boolean;
}

interface TargetSpec {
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

  public spawnWave(wave: number): number {
    this.clear();
    this.elapsedTime = 0;

    const specs = this.buildWaveSpecs(wave);
    for (const spec of specs) {
      this.createTarget(spec);
    }
    return this.targets.length;
  }

  private buildWaveSpecs(wave: number): TargetSpec[] {
    if (wave === 1) {
      return [
        { x: -4.2, y: 2.8, z: -15.5, radius: 1.35, points: 100, palette: CLASSIC_PALETTE },
        { x: 4.4, y: 3.1, z: -17.5, radius: 1.35, points: 100, palette: CLASSIC_PALETTE },
        { x: 0.0, y: 4.3, z: -23.0, radius: 1.25, points: 150, palette: TEAL_PALETTE },
        { x: -6.2, y: 4.8, z: -27.5, radius: 1.25, points: 150, palette: CLASSIC_PALETTE },
        { x: 6.0, y: 5.5, z: -31.5, radius: 1.15, points: 250, palette: GOLD_PALETTE },
      ];
    }

    if (wave === 2) {
      return [
        { x: -5.5, y: 2.9, z: -16.5, radius: 1.2, points: 100, palette: CLASSIC_PALETTE },
        { x: 5.5, y: 3.4, z: -18.5, radius: 1.2, points: 100, palette: CLASSIC_PALETTE },
        {
          x: 0.0,
          y: 4.2,
          z: -22.5,
          radius: 1.15,
          points: 175,
          palette: TEAL_PALETTE,
          moveAxis: 'x',
          moveAmplitude: 3.6,
          moveSpeed: 1.15,
          movePhase: 0,
        },
        {
          x: -6.5,
          y: 5.0,
          z: -28.0,
          radius: 1.1,
          points: 175,
          palette: CLASSIC_PALETTE,
          moveAxis: 'y',
          moveAmplitude: 1.3,
          moveSpeed: 1.4,
          movePhase: 1.2,
        },
        { x: 6.8, y: 5.6, z: -32.0, radius: 1.05, points: 200, palette: TEAL_PALETTE },
        {
          x: 0.0,
          y: 6.4,
          z: -36.0,
          radius: 0.95,
          points: 300,
          palette: GOLD_PALETTE,
          moveAxis: 'x',
          moveAmplitude: 4.2,
          moveSpeed: 1.35,
          movePhase: Math.PI,
        },
      ];
    }

    // Procedural escalating waves for wave 3+
    const count = Math.min(8, 5 + wave);
    const specs: TargetSpec[] = [];
    for (let i = 0; i < count; i++) {
      const laneFrac = count > 1 ? i / (count - 1) : 0.5;
      const x = THREE.MathUtils.lerp(-8.8, 8.8, laneFrac) + (Math.random() - 0.5) * 1.4;
      const z = -15.5 - ((i * 7 + wave * 3) % 5) * 5.2 - Math.random() * 2.2;
      const isGold = i === count - 1 || (i % 4 === 3 && wave >= 3);
      const isTeal = !isGold && i % 2 === 1;
      const radius = isGold
        ? Math.max(0.82, 1.05 - wave * 0.03)
        : Math.max(0.95, 1.25 - wave * 0.03);
      const y = 2.6 + ((i * 1.7 + wave) % 4.4);
      const shouldMove = i % 2 === 0 || isGold;
      const moveAxis: 'none' | 'x' | 'y' = shouldMove ? (i % 3 === 0 ? 'y' : 'x') : 'none';

      specs.push({
        x,
        y,
        z,
        radius,
        points: isGold ? 300 : isTeal ? 175 : 125,
        palette: isGold ? GOLD_PALETTE : isTeal ? TEAL_PALETTE : CLASSIC_PALETTE,
        moveAxis,
        moveAmplitude: moveAxis === 'x' ? 2.4 + Math.min(2.6, wave * 0.35) : 1.15,
        moveSpeed: 0.95 + Math.min(1.4, wave * 0.16) + Math.random() * 0.35,
        movePhase: i * 1.35,
      });
    }
    return specs;
  }

  private createTarget(spec: TargetSpec): void {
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

    // Kinematic Rapier body rotated +90 deg around X so cylinder flat faces aim along +/-Z
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spec.x, spec.y, spec.z)
      .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cylinder(halfThickness, spec.radius)
      .setRestitution(0.4)
      .setFriction(0.5)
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
      destroyed: false,
    };

    this.targets.push(target);
    this.colliderToTarget.set(collider.handle, target);
  }

  public update(dt: number): void {
    this.elapsedTime += dt;
    for (const target of this.targets) {
      if (target.destroyed || target.moveAxis === 'none') continue;

      const offset = Math.sin(this.elapsedTime * target.moveSpeed + target.movePhase) * target.moveAmplitude;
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

  public destroyTarget(target: DiskTarget): void {
    if (target.destroyed) return;
    target.destroyed = true;

    this.colliderToTarget.delete(target.collider.handle);
    this.world.removeRigidBody(target.body);

    this.group.remove(target.mesh);
    target.diskMesh.geometry.dispose();
    if (Array.isArray(target.diskMesh.material)) {
      for (const m of target.diskMesh.material) {
        m.dispose();
      }
    }
    if (target.standMesh) {
      target.standMesh.geometry.dispose();
    }
  }

  public clear(): void {
    for (const target of this.targets) {
      if (!target.destroyed) {
        this.colliderToTarget.delete(target.collider.handle);
        this.world.removeRigidBody(target.body);
        this.group.remove(target.mesh);
        target.diskMesh.geometry.dispose();
        if (Array.isArray(target.diskMesh.material)) {
          for (const m of target.diskMesh.material) {
            m.dispose();
          }
        }
        if (target.standMesh) {
          target.standMesh.geometry.dispose();
        }
      }
    }
    this.targets.length = 0;
    this.colliderToTarget.clear();
  }
}
