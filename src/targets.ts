import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  DiskStageDefinition,
  LevelTargetSpec,
  TargetKind,
  TargetMovePattern,
  getCampaignStage,
} from './levels';
import { TargetPreviewCollider } from './slingshot';
import {
  ARMORED_PALETTE,
  CLASSIC_PALETTE,
  GOLD_PALETTE,
  HAZARD_PALETTE,
  POPUP_PALETTE,
  RESONATOR_PALETTE,
  TEAL_PALETTE,
  TargetPalette,
  createSpecialTargetFaceTexture,
  createTargetFaceTexture,
} from './textures';

interface ShieldState {
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  width: number;
  height: number;
  amplitude: number;
  speed: number;
  phase: number;
  zOffset: number;
}

export interface DiskTarget {
  id: number;
  kind: TargetKind;
  hp: number;
  maxHp: number;
  isExposed: boolean;
  mesh: THREE.Group;
  diskMesh: THREE.Mesh;
  standMesh: THREE.Mesh | null;
  armorRingMesh: THREE.Mesh | null;
  timerRingMesh: THREE.Mesh | null;
  shield: ShieldState | null;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  basePosition: THREE.Vector3;
  position: THREE.Vector3;
  radius: number;
  halfThickness: number;
  points: number;
  palette: TargetPalette;
  movePattern: TargetMovePattern;
  moveAmplitude: number;
  moveAmplitudeY: number;
  moveSpeed: number;
  movePhase: number;
  popupUpSec: number;
  popupDownSec: number;
  popupPhase: number;
  popupOpenFactor: number;
  wobbleTimer: number;
  wobbleDirX: number;
  wobbleDirY: number;
  destroyed: boolean;
}

export class TargetManager {
  private readonly group = new THREE.Group();
  private readonly targets: DiskTarget[] = [];
  private readonly colliderToTarget = new Map<number, DiskTarget>();
  private readonly shieldColliders = new Map<number, ShieldState>();
  private readonly textures = new Map<TargetPalette, THREE.CanvasTexture>();
  private readonly armoredFaceTex: THREE.CanvasTexture;
  private readonly armoredCrackedFaceTex: THREE.CanvasTexture;
  private readonly resonatorFaceTex: THREE.CanvasTexture;
  private readonly hazardFaceTex: THREE.CanvasTexture;
  private readonly standMaterial: THREE.MeshStandardMaterial;
  private readonly shieldMaterial: THREE.MeshStandardMaterial;
  private readonly armorRingMaterial: THREE.MeshStandardMaterial;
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
    this.shieldMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.34,
      metalness: 0.85,
    });
    this.armorRingMaterial = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.28,
      metalness: 0.88,
    });

    this.textures.set(CLASSIC_PALETTE, createTargetFaceTexture(CLASSIC_PALETTE));
    this.textures.set(GOLD_PALETTE, createTargetFaceTexture(GOLD_PALETTE));
    this.textures.set(TEAL_PALETTE, createTargetFaceTexture(TEAL_PALETTE));
    this.textures.set(POPUP_PALETTE, createTargetFaceTexture(POPUP_PALETTE));
    this.textures.set(ARMORED_PALETTE, createTargetFaceTexture(ARMORED_PALETTE));
    this.textures.set(RESONATOR_PALETTE, createTargetFaceTexture(RESONATOR_PALETTE));
    this.textures.set(HAZARD_PALETTE, createTargetFaceTexture(HAZARD_PALETTE));

    this.armoredFaceTex = createSpecialTargetFaceTexture('armored');
    this.armoredCrackedFaceTex = createSpecialTargetFaceTexture('armored-cracked');
    this.resonatorFaceTex = createSpecialTargetFaceTexture('resonator');
    this.hazardFaceTex = createSpecialTargetFaceTexture('hazard');

    this.scene.add(this.group);
  }

  public spawnDefinition(definition: DiskStageDefinition): DiskStageDefinition {
    this.clear();
    this.elapsedTime = 0;

    for (const spec of definition.targets) {
      this.createTarget(spec);
    }
    return definition;
  }

  public spawnLevel(stageNumber: number): DiskStageDefinition {
    const stage = getCampaignStage(stageNumber);
    if (stage.stageType !== 'disks') {
      throw new Error(`Stage ${stageNumber} is a boss stage, not a disk stage.`);
    }
    return this.spawnDefinition(stage);
  }

  private getInitialFaceTexture(spec: LevelTargetSpec, kind: TargetKind): THREE.CanvasTexture {
    if (kind === 'armored') return this.armoredFaceTex;
    if (kind === 'resonator') return this.resonatorFaceTex;
    if (kind === 'hazard') return this.hazardFaceTex;
    return this.textures.get(spec.palette) ?? this.textures.get(CLASSIC_PALETTE)!;
  }

  private createTarget(spec: LevelTargetSpec): void {
    const kind: TargetKind = spec.kind ?? 'standard';
    const maxHp = kind === 'armored' ? 2 : 1;
    const halfThickness = 0.12;
    const thickness = halfThickness * 2;
    const faceTex = this.getInitialFaceTexture(spec, kind);

    const sideMat = new THREE.MeshStandardMaterial({
      color: spec.palette.edge,
      roughness: kind === 'armored' ? 0.32 : 0.5,
      metalness: kind === 'armored' ? 0.78 : 0.18,
    });
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: kind === 'resonator' ? 0.22 : 0.38,
      metalness: kind === 'armored' ? 0.45 : 0.08,
      emissive: kind === 'resonator' ? 0x059669 : kind === 'hazard' ? 0x450a0a : 0x000000,
      emissiveIntensity: kind === 'resonator' ? 0.35 : kind === 'hazard' ? 0.25 : 0,
    });

    const diskGeo = new THREE.CylinderGeometry(spec.radius, spec.radius, thickness, 36);
    const diskMesh = new THREE.Mesh(diskGeo, [sideMat, faceMat, faceMat]);
    diskMesh.rotation.x = Math.PI / 2;
    diskMesh.castShadow = true;
    diskMesh.receiveShadow = true;

    const container = new THREE.Group();
    container.position.set(spec.x, spec.y, spec.z);
    container.add(diskMesh);

    // Metallic rim collar around Armored 2-HP disks (removed when armor cracks!)
    let armorRingMesh: THREE.Mesh | null = null;
    if (kind === 'armored') {
      const collarGeo = new THREE.TorusGeometry(spec.radius * 0.96, 0.11, 10, 28);
      armorRingMesh = new THREE.Mesh(collarGeo, this.armorRingMaterial);
      armorRingMesh.position.z = 0.06;
      armorRingMesh.castShadow = true;
      container.add(armorRingMesh);
    }

    // Shrinking golden timing halo around Pop-Up targets
    let timerRingMesh: THREE.Mesh | null = null;
    if (kind === 'popup') {
      const ringGeo = new THREE.RingGeometry(spec.radius + 0.08, spec.radius + 0.22, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      timerRingMesh = new THREE.Mesh(ringGeo, ringMat);
      timerRingMesh.position.z = 0.14;
      container.add(timerRingMesh);
    }

    const movePattern: TargetMovePattern = spec.movePattern ?? spec.moveAxis ?? 'none';

    // Slim vertical support post under stationary grounded targets
    let standMesh: THREE.Mesh | null = null;
    if (movePattern === 'none') {
      const postHeight = Math.max(0.2, spec.y - spec.radius + 0.05);
      const postGeo = new THREE.CylinderGeometry(0.065, 0.09, postHeight, 10);
      standMesh = new THREE.Mesh(postGeo, this.standMaterial);
      standMesh.position.set(0, -spec.radius - postHeight * 0.5 + 0.05, 0);
      standMesh.castShadow = true;
      standMesh.receiveShadow = true;
      container.add(standMesh);
    }

    this.group.add(container);

    // Kinematic Rapier sensor rotated +90 deg around X so cylinder faces aim along +/-Z
    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spec.x, spec.y, spec.z)
      .setRotation({ x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 });
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.cylinder(halfThickness, spec.radius)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(colliderDesc, body);

    // Optional solid sliding iron shield baffle in front of target
    let shield: ShieldState | null = null;
    if (spec.shield) {
      const zOff = spec.shield.zOffset ?? 0.72;
      const sx = spec.shield.width;
      const sy = spec.shield.height;
      const sz = 0.22;
      const shieldGeo = new THREE.BoxGeometry(sx, sy, sz);
      const shieldMesh = new THREE.Mesh(shieldGeo, this.shieldMaterial);
      shieldMesh.position.set(spec.x, spec.y, spec.z + zOff);
      shieldMesh.castShadow = true;
      shieldMesh.receiveShadow = true;
      this.group.add(shieldMesh);

      const sBody = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spec.x, spec.y, spec.z + zOff)
      );
      const sCol = this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(sx * 0.5, sy * 0.5, sz * 0.5)
          .setRestitution(0.72)
          .setFriction(0.35)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        sBody
      );

      shield = {
        mesh: shieldMesh,
        body: sBody,
        collider: sCol,
        width: sx,
        height: sy,
        amplitude: spec.shield.amplitude,
        speed: spec.shield.speed,
        phase: spec.shield.phase ?? 0,
        zOffset: zOff,
      };
      this.shieldColliders.set(sCol.handle, shield);
    }

    const target: DiskTarget = {
      id: this.nextId++,
      kind,
      hp: maxHp,
      maxHp,
      isExposed: true,
      mesh: container,
      diskMesh,
      standMesh,
      armorRingMesh,
      timerRingMesh,
      shield,
      body,
      collider,
      basePosition: new THREE.Vector3(spec.x, spec.y, spec.z),
      position: new THREE.Vector3(spec.x, spec.y, spec.z),
      radius: spec.radius,
      halfThickness,
      points: spec.points,
      palette: spec.palette,
      movePattern,
      moveAmplitude: spec.moveAmplitude ?? 0,
      moveAmplitudeY: spec.moveAmplitudeY ?? spec.moveAmplitude ?? 0,
      moveSpeed: spec.moveSpeed ?? 0,
      movePhase: spec.movePhase ?? 0,
      popupUpSec: spec.popupUpSec ?? 3.2,
      popupDownSec: spec.popupDownSec ?? 1.7,
      popupPhase: spec.popupPhase ?? 0,
      popupOpenFactor: 1,
      wobbleTimer: 0,
      wobbleDirX: 0,
      wobbleDirY: 0,
      destroyed: false,
    };

    this.targets.push(target);
    this.colliderToTarget.set(collider.handle, target);
  }

  /** Cracks armor on a 2-HP Armored disk; returns true if armor absorbed the hit (1 HP left). */
  public crackArmor(target: DiskTarget): boolean {
    if (target.destroyed || target.hp <= 1) return false;
    target.hp -= 1;

    // Swap face material to glowing cracked core
    if (Array.isArray(target.diskMesh.material)) {
      const faceMat = target.diskMesh.material[1] as THREE.MeshStandardMaterial | undefined;
      if (faceMat) {
        faceMat.map = this.armoredCrackedFaceTex;
        faceMat.emissive.setHex(0xea580c);
        faceMat.emissiveIntensity = 0.42;
        faceMat.needsUpdate = true;
      }
    }

    if (target.armorRingMesh) {
      target.mesh.remove(target.armorRingMesh);
      target.armorRingMesh.geometry.dispose();
      target.armorRingMesh = null;
    }

    this.triggerWobble(target, 0, 1);
    return true;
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
      if (!t.destroyed && t.kind !== 'hazard' && t.position.z < deepest) {
        deepest = t.position.z;
      }
    }
    return deepest;
  }

  public isShieldCollider(handle: number): boolean {
    return this.shieldColliders.has(handle);
  }

  public getShieldPosition(handle: number): THREE.Vector3 | null {
    const s = this.shieldColliders.get(handle);
    return s ? s.mesh.position.clone() : null;
  }

  public getTargetsWithinRadius(center: THREE.Vector3, radius: number, excludeId: number): DiskTarget[] {
    const hits: DiskTarget[] = [];
    const rSq = radius * radius;
    for (const t of this.targets) {
      if (t.destroyed || t.id === excludeId || t.kind === 'hazard') continue;
      if (t.position.distanceToSquared(center) <= rSq) {
        hits.push(t);
      }
    }
    return hits;
  }

  public update(dt: number): void {
    this.elapsedTime += dt;
    for (const target of this.targets) {
      if (target.destroyed) continue;

      // Update motion pattern
      let nx = target.basePosition.x;
      let ny = target.basePosition.y;
      let nz = target.basePosition.z;
      const arg = this.elapsedTime * target.moveSpeed + target.movePhase;

      switch (target.movePattern) {
        case 'x':
          nx += Math.sin(arg) * target.moveAmplitude;
          break;
        case 'y':
          ny += Math.sin(arg) * target.moveAmplitude;
          break;
        case 'z':
          nz += Math.sin(arg) * target.moveAmplitude;
          break;
        case 'orbit':
          nx += Math.cos(arg) * target.moveAmplitude;
          ny += Math.sin(arg) * target.moveAmplitudeY;
          break;
        case 'figure8':
          nx += Math.sin(arg) * target.moveAmplitude;
          ny += Math.sin(arg * 2) * target.moveAmplitudeY;
          break;
        default:
          break;
      }

      target.position.set(nx, ny, nz);
      target.mesh.position.set(nx, ny, nz);
      target.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });

      // Timed Pop-Up shutter state
      let flipX = 0;
      if (target.kind === 'popup') {
        const cycle = target.popupUpSec + target.popupDownSec;
        const phaseT = (this.elapsedTime + target.popupPhase) % cycle;
        const shouldBeUp = phaseT < target.popupUpSec;
        const goal = shouldBeUp ? 1 : 0;
        target.popupOpenFactor += (goal - target.popupOpenFactor) * Math.min(1, dt * 12);
        target.isExposed = target.popupOpenFactor > 0.55;
        flipX = (1 - target.popupOpenFactor) * (Math.PI * 0.48);

        if (target.timerRingMesh) {
          target.timerRingMesh.visible = shouldBeUp;
          if (shouldBeUp) {
            const remFrac = Math.max(0.05, 1 - phaseT / target.popupUpSec);
            target.timerRingMesh.scale.setScalar(0.88 + remFrac * 0.22);
            const mat = target.timerRingMesh.material as THREE.MeshBasicMaterial;
            mat.color.setHex(remFrac < 0.28 ? 0xf87171 : 0xfde047);
            mat.opacity = 0.45 + remFrac * 0.45;
          }
        }
      }

      // Subtle pulse on emerald Resonator disks
      if (target.kind === 'resonator') {
        const pulse = 1 + Math.sin(this.elapsedTime * 5.2 + target.id) * 0.04;
        target.diskMesh.scale.setScalar(pulse);
      }

      // Apply graze wobble or pop-up shutter rotation
      if (target.wobbleTimer > 0) {
        target.wobbleTimer = Math.max(0, target.wobbleTimer - dt);
        const norm = target.wobbleTimer / 0.42;
        const swing = Math.sin((1 - norm) * Math.PI * 5) * norm * 0.28;
        target.diskMesh.rotation.x = Math.PI / 2 + flipX + swing * target.wobbleDirY;
        target.diskMesh.rotation.z = swing * target.wobbleDirX;
      } else {
        target.diskMesh.rotation.x = Math.PI / 2 + flipX;
        target.diskMesh.rotation.z = 0;
      }

      // Slide attached iron blocker shield
      if (target.shield) {
        const s = target.shield;
        const sx = nx + Math.sin(this.elapsedTime * s.speed + s.phase) * s.amplitude;
        const sy = ny;
        const sz = nz + s.zOffset;
        s.mesh.position.set(sx, sy, sz);
        s.body.setNextKinematicTranslation({ x: sx, y: sy, z: sz });
      }
    }
  }

  public getByColliderHandle(handle: number): DiskTarget | undefined {
    const target = this.colliderToTarget.get(handle);
    if (!target || target.destroyed || !target.isExposed) return undefined;
    return target;
  }

  public getActiveTargets(): DiskTarget[] {
    return this.targets.filter((t) => !t.destroyed && t.isExposed);
  }

  public getPreviewColliders(): TargetPreviewCollider[] {
    const list: TargetPreviewCollider[] = [];
    for (const t of this.targets) {
      if (t.destroyed || !t.isExposed) continue;
      list.push({
        position: t.position,
        radius: t.radius,
        halfThickness: t.halfThickness,
      });
    }
    return list;
  }

  /** Remaining required targets (excludes Crimson Hazard decoys). */
  public getRemainingCount(): number {
    let count = 0;
    for (const t of this.targets) {
      if (!t.destroyed && t.kind !== 'hazard') count++;
    }
    return count;
  }

  /** Total required targets (excludes Crimson Hazard decoys). */
  public getTotalCount(): number {
    let count = 0;
    for (const t of this.targets) {
      if (t.kind !== 'hazard') count++;
    }
    return count;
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
    if (target.armorRingMesh) {
      target.armorRingMesh.geometry.dispose();
    }
    if (target.timerRingMesh) {
      target.timerRingMesh.geometry.dispose();
      (target.timerRingMesh.material as THREE.Material).dispose();
    }
    if (target.shield) {
      this.shieldColliders.delete(target.shield.collider.handle);
      this.world.removeRigidBody(target.shield.body);
      this.group.remove(target.shield.mesh);
      target.shield.mesh.geometry.dispose();
      target.shield = null;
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
    this.shieldColliders.clear();
  }
}
