import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { SoundEffects } from './audio';
import { ArenaBackdropHandle, buildArenaBackdrop } from './background';
import { BossTower } from './boss';
import { BOSS_PHYSICS_CONFIG } from './bossTowerTypes';
import { TOTAL_LEVELS } from './levels';
import { ShatterParticleSystem } from './particles';
import { GameSettings, SettingsUI } from './settings';
import { SlingshotRig } from './slingshot';
import { DiskTarget, TargetManager } from './targets';

interface Projectile {
  id: number;
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  prevPos: THREE.Vector3;
  age: number;
  hasHitTarget: boolean;
}

const GRAVITY_Y = -9.81;
const PROJECTILE_RADIUS = 0.18;
const MIN_PULL_Z = 0.35;
const MAX_PULL_Z = 1.95;
const MAX_CHARGE_SECONDS = 1.5;
const MIN_LAUNCH_SPEED = 18;
const MAX_LAUNCH_SPEED = 56;
const RELOAD_DELAY = 0.22;

/** Boss Level comes after the regular levels. */
const BOSS_LEVEL = TOTAL_LEVELS + 1;
/** Fraction of tower blocks that must be knocked down (eval_tower.mjs criteria) to defeat the boss. */
const BOSS_WIN_FRACTION = 0.65;
const BOSS_POINTS_PER_BLOCK = 20;
const BOSS_DEFEAT_BONUS = 2000;

interface CameraPose {
  fov: number;
  minHorizontalFov: number;
  maxPortraitFov: number;
  portraitPullbackZ: number;
  portraitLookYOffset: number;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

// Both poses are fixed behind the stationary slingshot; on narrower tablet/phone screens
// they smoothly widen FOV and pull slightly back in Z to frame all targets and the 33 m tower cleanly.
const LEVEL_CAMERA: CameraPose = {
  fov: 52,
  minHorizontalFov: 60,
  maxPortraitFov: 74,
  portraitPullbackZ: 3.1,
  portraitLookYOffset: 0.35,
  position: new THREE.Vector3(0, 3.35, 6.0),
  lookAt: new THREE.Vector3(0, 2.65, -24),
};
const BOSS_CAMERA: CameraPose = {
  fov: 70,
  minHorizontalFov: 62,
  maxPortraitFov: 78,
  portraitPullbackZ: 3.6,
  portraitLookYOffset: 1.1,
  position: new THREE.Vector3(0, 3.6, 9.5),
  lookAt: new THREE.Vector3(0, 9.5, -24),
};

export class SlingshotGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;

  private readonly backdrop: ArenaBackdropHandle;
  private readonly slingshot: SlingshotRig;
  private readonly targets: TargetManager;
  private readonly particles: ShatterParticleSystem;
  private readonly audio = new SoundEffects();
  private readonly settingsUI: SettingsUI;

  private showTrajectoryGuide = true;
  private activeCameraPose: CameraPose = LEVEL_CAMERA;

  private readonly projectiles: Projectile[] = [];
  private readonly projectileByCollider = new Map<number, Projectile>();
  private readonly projectileGeo = new THREE.SphereGeometry(PROJECTILE_RADIUS, 20, 20);
  private readonly projectileMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.24,
    metalness: 0.78,
  });
  private nextProjectileId = 1;
  private lastScoredShotId = 0;

  // Boss Level state
  private boss: BossTower | null = null;
  private bossDefeated = false;
  private bossShots = 0;
  private readonly bossProjectileGeo = new THREE.SphereGeometry(
    BOSS_PHYSICS_CONFIG.projectileRadius,
    20,
    20
  );
  private readonly bossProjectileMat = new THREE.MeshStandardMaterial({
    color: 0x1f2937,
    roughness: 0.32,
    metalness: 0.9,
  });

  // Aiming & Z-draw charge state
  private isAiming = false;
  private activePointerId: number | null = null;
  private activePointerType = 'mouse';
  private aimNdc = new THREE.Vector2(0, 0.12);
  private holdDuration = 0;
  private chargeFraction = 0;
  private reloadTimer = 0;

  // Pouch spring return after release
  private pouchSpringPos = new THREE.Vector3();
  private pouchSpringVel = new THREE.Vector3();
  private isRebounding = false;

  // Raycaster for mapping X/Y screen drag cleanly to downrange aim
  private readonly raycaster = new THREE.Raycaster();
  private readonly levelAimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 24);
  private readonly bossAimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 22);

  // Score / level state
  private score = 0;
  private level = 1;
  private streak = 0;
  private levelAdvanceTimer: number | null = null;
  private bannerTimeout: number | null = null;

  // Loop timing & lifecycle
  private lastTimestamp = 0;
  private physicsAccumulator = 0;
  private readonly fixedDt = 1 / 60;
  private rafId: number | null = null;
  private disposed = false;

  // Bound window/viewport listeners for clean disposal
  private resizeObserver: ResizeObserver | null = null;
  private readonly onWindowBlur = (): void => {
    if (this.isAiming) this.cancelAim();
  };
  private readonly onWindowKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isAiming && !this.settingsUI.isOpen()) {
      this.cancelAim();
    }
  };
  private readonly onViewportResize = (): void => {
    this.syncViewportSize();
  };

  // HUD elements
  private readonly scoreEl: HTMLElement;
  private readonly levelEl: HTMLElement;
  private readonly targetsEl: HTMLElement;
  private readonly targetsLabelEl: HTMLElement;
  private readonly streakEl: HTMLElement;
  private readonly chargePanelEl: HTMLElement;
  private readonly chargeFillEl: HTMLElement;
  private readonly powerPctEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly bossBtn: HTMLButtonElement | null;
  private readonly cancelShotBtn: HTMLButtonElement | null;

  constructor(private readonly container: HTMLElement) {
    this.scoreEl = document.getElementById('score-value')!;
    this.levelEl = document.getElementById('level-value')!;
    this.targetsEl = document.getElementById('targets-value')!;
    this.targetsLabelEl = document.getElementById('targets-label')!;
    this.streakEl = document.getElementById('streak-value')!;
    this.chargePanelEl = document.getElementById('charge-panel')!;
    this.chargeFillEl = document.getElementById('charge-fill')!;
    this.powerPctEl = document.getElementById('power-pct')!;
    this.bannerEl = document.getElementById('banner')!;
    this.resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;
    this.bossBtn = document.getElementById('boss-btn') as HTMLButtonElement | null;
    this.cancelShotBtn = document.getElementById('cancel-shot-btn') as HTMLButtonElement | null;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Fixed Camera behind the stationary slingshot
    this.scene = new THREE.Scene();

    const { width, height } = this.getViewportDimensions();
    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 340);
    this.syncViewportSize();

    // Rapier 3D Physics World
    this.world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
    this.eventQueue = new RAPIER.EventQueue(true);

    // Rich 3D sky, lighting, and arena backdrop module
    this.backdrop = buildArenaBackdrop(this.scene, this.world);

    // Game subsystems
    this.slingshot = new SlingshotRig(this.scene);
    this.pouchSpringPos.copy(this.slingshot.restPouchPos);
    this.targets = new TargetManager(this.scene, this.world);
    this.particles = new ShatterParticleSystem(this.scene);

    // Settings UI module (Audio, FPS counter, Gravity guide line)
    this.settingsUI = new SettingsUI(undefined, (settings) => {
      this.applySettings(settings);
    });
    this.applySettings(this.settingsUI.getSettings());

    this.bindEvents();

    // Respect `?boss` (unless explicitly `?boss=false`) on initial load
    const bossParam = new URLSearchParams(window.location.search).get('boss');
    const startInBoss = bossParam !== null && bossParam.toLowerCase() !== 'false' && bossParam !== '0';
    this.startNewGame(startInBoss);
  }

  private getViewportDimensions(): { width: number; height: number } {
    const vv = window.visualViewport;
    const width = Math.max(
      1,
      Math.round(this.container.clientWidth || vv?.width || window.innerWidth || 1)
    );
    const height = Math.max(
      1,
      Math.round(this.container.clientHeight || vv?.height || window.innerHeight || 1)
    );
    return { width, height };
  }

  private syncViewportSize(): void {
    const { width, height } = this.getViewportDimensions();
    const isSmallScreen = Math.min(width, height) <= 768;
    const maxPixelRatio = isSmallScreen ? 1.5 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.applyCameraPose(this.activeCameraPose, width, height);
  }

  private applyCameraPose(pose: CameraPose, explicitWidth?: number, explicitHeight?: number): void {
    this.activeCameraPose = pose;
    const dims =
      explicitWidth && explicitHeight
        ? { width: explicitWidth, height: explicitHeight }
        : this.getViewportDimensions();
    const aspect = Math.max(0.3, dims.width / Math.max(1, dims.height));

    let effectiveFov = pose.fov;
    let extraZ = 0;
    let extraLookY = 0;

    if (aspect < 1.15) {
      // Narrow tablet portrait & phone portrait: combine moderate FOV widening with subtle Z pullback
      // so outer targets and the 33 m Boss Tower stay framed without extreme fisheye distortion.
      const narrowFactor = THREE.MathUtils.clamp((1.15 - aspect) / 0.7, 0, 1);
      const minHalfHFovRad = THREE.MathUtils.degToRad(pose.minHorizontalFov * 0.5);
      const neededVFovDeg = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(minHalfHFovRad) / aspect));
      effectiveFov = THREE.MathUtils.clamp(
        Math.max(pose.fov, neededVFovDeg),
        pose.fov,
        pose.maxPortraitFov
      );
      extraZ = pose.portraitPullbackZ * narrowFactor;
      extraLookY = pose.portraitLookYOffset * narrowFactor;
    } else if (dims.height <= 480 && aspect > 1.55) {
      // Short landscape phone: slight vertical breathing room for high arcs
      effectiveFov = Math.min(pose.fov + 4, 78);
    }

    this.camera.aspect = aspect;
    this.camera.fov = effectiveFov;
    this.camera.position.set(pose.position.x, pose.position.y + extraLookY * 0.35, pose.position.z + extraZ);
    this.camera.lookAt(pose.lookAt.x, pose.lookAt.y + extraLookY, pose.lookAt.z);
    this.camera.updateProjectionMatrix();
  }

  private applySettings(settings: GameSettings): void {
    this.audio.setEnabled(settings.audioEnabled);
    this.showTrajectoryGuide = settings.showTrajectoryGuide;

    if (!this.showTrajectoryGuide) {
      this.slingshot.updateTrajectory(
        false,
        this.slingshot.restPouchPos,
        new THREE.Vector3(0, 0, -1),
        GRAVITY_Y,
        0,
        []
      );
    }
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.isAiming) this.cancelAim();
      this.showBanner('Graphics context lost — restoring...', 2500);
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.settingsUI.isOpen()) return;
      this.audio.unlock();
      if (e.button === 2) {
        if (this.isAiming) this.cancelAim();
        return;
      }
      if (e.button !== 0 || this.reloadTimer > 0 || this.isAiming) return;

      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer was cancelled before capture
      }
      this.activePointerId = e.pointerId;
      this.activePointerType = e.pointerType || 'mouse';
      this.isAiming = true;
      this.isRebounding = false;
      this.holdDuration = 0;
      this.chargeFraction = 0;
      this.updateAimFromPointer(e.clientX, e.clientY, this.activePointerType);
      this.chargePanelEl.classList.add('active');
      this.setCancelShotVisible(true);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.isAiming || e.pointerId !== this.activePointerId) return;
      this.updateAimFromPointer(e.clientX, e.clientY, this.activePointerType);
    });

    const handleRelease = (e: PointerEvent) => {
      if (!this.isAiming || e.pointerId !== this.activePointerId) return;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      if (this.settingsUI.isOpen()) {
        this.cancelAim();
        return;
      }
      this.fireShot();
    };

    canvas.addEventListener('pointerup', handleRelease);
    canvas.addEventListener('pointercancel', (e) => {
      if (this.isAiming && e.pointerId === this.activePointerId) {
        this.cancelAim();
      }
    });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (this.isAiming && e.pointerId === this.activePointerId) {
        this.cancelAim();
      }
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('keydown', this.onWindowKeyDown);
    window.addEventListener('resize', this.onViewportResize);
    window.addEventListener('orientationchange', this.onViewportResize);
    window.visualViewport?.addEventListener('resize', this.onViewportResize);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncViewportSize();
      });
      this.resizeObserver.observe(this.container);
    }

    if (this.cancelShotBtn) {
      this.cancelShotBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.isAiming) this.cancelAim();
      });
      this.cancelShotBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.isAiming) this.cancelAim();
      });
    }

    this.resetBtn.addEventListener('click', () => {
      this.startNewGame(false);
    });

    if (this.bossBtn) {
      this.bossBtn.addEventListener('click', () => {
        if (this.levelAdvanceTimer !== null) {
          window.clearTimeout(this.levelAdvanceTimer);
          this.levelAdvanceTimer = null;
        }
        this.audio.unlock();
        this.enterBossLevel();
      });
    }
  }

  private setCancelShotVisible(visible: boolean): void {
    if (!this.cancelShotBtn) return;
    this.cancelShotBtn.classList.toggle('is-hidden', !visible);
  }

  private updateAimFromPointer(clientX: number, clientY: number, pointerType = 'mouse'): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    let ny = -((clientY - rect.top) / rect.height) * 2 + 1;

    // On touch screens, nudge aim slightly above the fingertip so your thumb doesn't hide the target
    if (pointerType === 'touch') {
      ny += 0.08;
    }

    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;

    this.aimNdc.set(
      THREE.MathUtils.clamp(nx, -0.96, 0.96),
      THREE.MathUtils.clamp(ny, -0.78, 0.96)
    );
  }

  private computeAimAndLaunch(): {
    pouchPos: THREE.Vector3;
    aimDir: THREE.Vector3;
    launchSpeed: number;
    launchVelocity: THREE.Vector3;
  } {
    const inBoss = this.boss !== null;
    if (inBoss) {
      this.bossAimPlane.constant = -this.boss!.definition.centerZ;
    }
    const plane = inBoss ? this.bossAimPlane : this.levelAimPlane;
    const planeZ = inBoss ? this.boss!.definition.centerZ : -24;

    // Cast ray from fixed camera through dragged pointer coordinates to set X & Y aim
    this.raycaster.setFromCamera(this.aimNdc, this.camera);
    const aimTarget = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(plane, aimTarget);
    if (!hit) {
      aimTarget.set(
        this.aimNdc.x * 14,
        inBoss ? 10 + this.aimNdc.y * 16 : 2.8 + this.aimNdc.y * 8,
        planeZ
      );
    }

    aimTarget.x = THREE.MathUtils.clamp(aimTarget.x, -18, 18);
    aimTarget.y = THREE.MathUtils.clamp(aimTarget.y, inBoss ? 0.5 : 0.9, inBoss ? 36.0 : 17.5);

    // Holding longer pulls further back in +Z for higher tension & launch speed
    const easedCharge = 1 - Math.pow(1 - this.chargeFraction, 1.35);
    const pullBackZ = THREE.MathUtils.lerp(MIN_PULL_Z, MAX_PULL_Z, easedCharge);
    const launchSpeed = THREE.MathUtils.lerp(MIN_LAUNCH_SPEED, MAX_LAUNCH_SPEED, easedCharge);

    // Preliminary direction from anchor to compute realistic counter-deflection of pouch in X/Y
    const rawDir = aimTarget.clone().sub(this.slingshot.anchorCenter).normalize();

    const pouchPos = new THREE.Vector3(
      THREE.MathUtils.clamp(-rawDir.x * (0.42 + easedCharge * 0.55), -0.54, 0.54),
      THREE.MathUtils.clamp(
        this.slingshot.anchorCenter.y - rawDir.y * (0.32 + easedCharge * 0.42) - 0.08,
        1.78,
        2.62
      ),
      pullBackZ
    );

    // Final aim vector from exact launch pouch position toward the downrange aim point
    const aimDir = aimTarget.clone().sub(pouchPos).normalize();
    const launchVelocity = aimDir.clone().multiplyScalar(launchSpeed);

    return { pouchPos, aimDir, launchSpeed, launchVelocity };
  }

  private fireShot(): void {
    const { pouchPos, launchVelocity } = this.computeAimAndLaunch();
    const firedCharge = this.chargeFraction;

    this.isAiming = false;
    this.activePointerId = null;
    this.chargePanelEl.classList.remove('active');
    this.setCancelShotVisible(false);
    this.slingshot.updateTrajectory(false, pouchPos, launchVelocity, GRAVITY_Y, 0, []);
    this.slingshot.setAmmoLoaded(false);
    this.reloadTimer = RELOAD_DELAY;

    // Kick off elastic rebound animation for empty pouch
    this.pouchSpringPos.copy(pouchPos);
    this.pouchSpringVel.set(0, 0, -18 - firedCharge * 16);
    this.isRebounding = true;

    this.spawnProjectile(pouchPos, launchVelocity);
    this.audio.playLaunch(firedCharge);

    this.holdDuration = 0;
    this.chargeFraction = 0;
    this.updateChargeHud();
  }

  private cancelAim(): void {
    const canvas = this.renderer.domElement;
    if (this.activePointerId !== null && canvas.hasPointerCapture(this.activePointerId)) {
      canvas.releasePointerCapture(this.activePointerId);
    }

    this.isAiming = false;
    this.activePointerId = null;
    this.holdDuration = 0;
    this.chargeFraction = 0;
    this.chargePanelEl.classList.remove('active');
    this.setCancelShotVisible(false);
    this.slingshot.updateTrajectory(
      false,
      this.slingshot.restPouchPos,
      new THREE.Vector3(0, 0, -1),
      GRAVITY_Y,
      0,
      []
    );
    this.pouchSpringPos.copy(this.slingshot.getPouchPosition());
    this.pouchSpringVel.set(0, 0, 0);
    this.isRebounding = true;
    this.updateChargeHud();
  }

  private spawnProjectile(origin: THREE.Vector3, velocity: THREE.Vector3): void {
    // Boss Level fires the heavier iron shot used by eval_tower.mjs so the tower can actually be toppled
    const inBoss = this.boss !== null;
    const radius = inBoss ? BOSS_PHYSICS_CONFIG.projectileRadius : PROJECTILE_RADIUS;
    const density = inBoss ? BOSS_PHYSICS_CONFIG.projectileDensity : 3.2;
    if (inBoss) this.bossShots++;

    const mesh = new THREE.Mesh(
      inBoss ? this.bossProjectileGeo : this.projectileGeo,
      inBoss ? this.bossProjectileMat : this.projectileMat
    );
    mesh.position.copy(origin);
    mesh.castShadow = true;
    this.scene.add(mesh);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(origin.x, origin.y, origin.z)
      .setLinvel(velocity.x, velocity.y, velocity.z)
      .setLinearDamping(0)
      .setAngularDamping(0.2)
      .setCcdEnabled(true);
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.ball(radius)
      .setRestitution(inBoss ? 0.35 : 0.52)
      .setFriction(0.45)
      .setDensity(density)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(colliderDesc, body);

    const proj: Projectile = {
      id: this.nextProjectileId++,
      mesh,
      body,
      collider,
      prevPos: origin.clone(),
      age: 0,
      hasHitTarget: false,
    };

    this.projectiles.push(proj);
    this.projectileByCollider.set(collider.handle, proj);
  }

  private removeProjectileAt(index: number): void {
    const proj = this.projectiles[index];
    this.projectileByCollider.delete(proj.collider.handle);
    this.world.removeRigidBody(proj.body);
    this.scene.remove(proj.mesh);
    this.projectiles.splice(index, 1);
  }

  private clearProjectiles(): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      this.removeProjectileAt(i);
    }
  }

  private handleTargetHit(target: DiskTarget, projectile: Projectile, impactPoint: THREE.Vector3): void {
    if (target.destroyed) return;

    const vel = projectile.body.linvel();
    const impactVelocity = new THREE.Vector3(vel.x, vel.y, vel.z);

    // Check proximity to disk center for bullseye bonus
    const radialDist = Math.hypot(
      impactPoint.x - target.position.x,
      impactPoint.y - target.position.y
    );
    const isBullseye = radialDist <= target.radius * 0.28;

    this.particles.spawnDiskShatter(
      target.position.clone(),
      target.radius,
      impactPoint,
      impactVelocity,
      target.palette.shardColors,
      isBullseye
    );
    this.targets.destroyTarget(target);
    this.audio.playShatter(isBullseye);

    projectile.hasHitTarget = true;
    this.lastScoredShotId = Math.max(this.lastScoredShotId, projectile.id);
    this.streak += 1;
    const streakBonus = Math.min(5, this.streak - 1) * 25;
    const earned = target.points + (isBullseye ? 100 : 0) + streakBonus;
    this.score += earned;

    if (isBullseye) {
      this.showBanner(`Bullseye! +${earned}`, 950);
    }

    this.updateStatsHud();

    // Advance through Levels 1 -> 2 -> 3 -> Boss Level when all circular disk targets are shattered
    if (this.targets.getRemainingCount() === 0 && this.levelAdvanceTimer === null) {
      this.audio.playWaveClear();

      if (this.level < TOTAL_LEVELS) {
        const clearedLevel = this.level;
        this.showBanner(`Level ${clearedLevel} Cleared!`, 1500);
        this.levelAdvanceTimer = window.setTimeout(() => {
          this.levelAdvanceTimer = null;
          this.clearProjectiles();
          this.level += 1;
          const nextDef = this.targets.spawnLevel(this.level);
          this.updateStatsHud();
          this.showBanner(`Level ${nextDef.level}: ${nextDef.name}`, 1800);
        }, 1600);
      } else {
        this.showBanner(`Level ${this.level} Cleared! The Boss awaits...`, 1800);
        this.levelAdvanceTimer = window.setTimeout(() => {
          this.levelAdvanceTimer = null;
          this.enterBossLevel();
        }, 2000);
      }
    }
  }

  private enterBossLevel(): void {
    this.cancelAim();
    this.isRebounding = false;
    this.clearProjectiles();
    this.particles.clear();
    this.targets.clear();
    this.disposeBoss();

    this.level = BOSS_LEVEL;
    this.bossDefeated = false;
    this.bossShots = 0;
    this.reloadTimer = 0;
    this.slingshot.setBossAmmo(true);
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    this.boss = new BossTower(this.scene, this.world);
    this.applyCameraPose(BOSS_CAMERA);
    this.updateStatsHud();
    this.showBanner(`Boss Level: ${this.boss.definition.name}`, 2400);
  }

  private disposeBoss(): void {
    if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
  }

  private updateBoss(): void {
    if (!this.boss) return;
    const newlyKnocked = this.boss.update();
    if (newlyKnocked > 0 && !this.bossDefeated) {
      this.score += newlyKnocked * BOSS_POINTS_PER_BLOCK;
      this.audio.playBlockImpact(newlyKnocked);
      this.updateStatsHud();
    }

    if (!this.bossDefeated && this.boss.getKnockedFraction() >= BOSS_WIN_FRACTION) {
      this.bossDefeated = true;
      this.score += BOSS_DEFEAT_BONUS;
      this.updateStatsHud();
      this.audio.playWaveClear();
      this.showBanner(
        `Boss Toppled in ${this.bossShots} shot${this.bossShots === 1 ? '' : 's'}! Score: ${this.score}`,
        4200
      );
      this.levelAdvanceTimer = window.setTimeout(() => {
        this.levelAdvanceTimer = null;
        this.startNewGame(false);
      }, 6500);
    }
  }

  private checkSweptTargetHits(): void {
    const activeTargets = this.targets.getActiveTargets();
    if (activeTargets.length === 0) return;

    for (const proj of this.projectiles) {
      const curr = proj.body.translation();
      const currPos = new THREE.Vector3(curr.x, curr.y, curr.z);
      const dz = currPos.z - proj.prevPos.z;

      for (const target of activeTargets) {
        if (target.destroyed) continue;

        const minZ = Math.min(proj.prevPos.z, currPos.z) - (target.halfThickness + PROJECTILE_RADIUS);
        const maxZ = Math.max(proj.prevPos.z, currPos.z) + (target.halfThickness + PROJECTILE_RADIUS);
        if (target.position.z < minZ || target.position.z > maxZ) continue;

        const alpha =
          Math.abs(dz) > 0.0001
            ? THREE.MathUtils.clamp((target.position.z - proj.prevPos.z) / dz, 0, 1)
            : 1;
        const hitX = proj.prevPos.x + (currPos.x - proj.prevPos.x) * alpha;
        const hitY = proj.prevPos.y + (currPos.y - proj.prevPos.y) * alpha;
        const dx = hitX - target.position.x;
        const dy = hitY - target.position.y;
        const hitRadius = target.radius + PROJECTILE_RADIUS;

        if (dx * dx + dy * dy <= hitRadius * hitRadius) {
          this.handleTargetHit(target, proj, new THREE.Vector3(hitX, hitY, target.position.z));
        }
      }
    }
  }

  private stepPhysics(dt: number): void {
    this.targets.update(dt);
    this.world.timestep = dt;
    this.world.step(this.eventQueue);

    // Process Rapier collision events between projectiles and circular disk targets
    this.eventQueue.drainCollisionEvents((handle1, handle2, started) => {
      if (!started) return;

      const t1 = this.targets.getByColliderHandle(handle1);
      const p2 = this.projectileByCollider.get(handle2);
      if (t1 && p2) {
        const p = p2.body.translation();
        this.handleTargetHit(t1, p2, new THREE.Vector3(p.x, p.y, p.z));
        return;
      }

      const t2 = this.targets.getByColliderHandle(handle2);
      const p1 = this.projectileByCollider.get(handle1);
      if (t2 && p1) {
        const p = p1.body.translation();
        this.handleTargetHit(t2, p1, new THREE.Vector3(p.x, p.y, p.z));
      }
    });

    // Swept safety check so max-speed shots never miss thin disks
    this.checkSweptTargetHits();

    // Boss tower: sync blocks, track knockdowns, and check the win condition
    this.updateBoss();

    // Sync projectile visuals & clean up expired shots
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.age += dt;
      const t = proj.body.translation();
      const r = proj.body.rotation();
      proj.mesh.position.set(t.x, t.y, t.z);
      proj.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      proj.prevPos.set(t.x, t.y, t.z);

      if (proj.age > 5.5 || t.z < -110 || t.y < -10) {
        // Only reset target streak during regular disk levels if no newer shot has scored
        if (
          this.boss === null &&
          !proj.hasHitTarget &&
          proj.id > this.lastScoredShotId &&
          this.streak > 0
        ) {
          this.streak = 0;
          this.updateStatsHud();
        }
        this.removeProjectileAt(i);
      }
    }
  }

  private updateSlingshotAndAim(dt: number): void {
    if (this.isAiming && this.settingsUI.isOpen()) {
      this.cancelAim();
    }

    if (this.reloadTimer > 0) {
      this.reloadTimer = Math.max(0, this.reloadTimer - dt);
      if (this.reloadTimer === 0) {
        this.slingshot.setAmmoLoaded(true);
      }
    }

    if (this.isAiming) {
      this.holdDuration = Math.min(MAX_CHARGE_SECONDS, this.holdDuration + dt);
      this.chargeFraction = this.holdDuration / MAX_CHARGE_SECONDS;

      const { pouchPos, launchVelocity } = this.computeAimAndLaunch();
      const displayPouch = pouchPos.clone();
      if (this.chargeFraction > 0.82) {
        const tremor = ((this.chargeFraction - 0.82) / 0.18) * 0.016;
        displayPouch.x += (Math.random() - 0.5) * tremor;
        displayPouch.y += (Math.random() - 0.5) * tremor;
      }
      this.slingshot.updatePouchVisual(displayPouch, this.chargeFraction, true);

      const inBoss = this.boss !== null;
      const activeRadius = inBoss ? BOSS_PHYSICS_CONFIG.projectileRadius : PROJECTILE_RADIUS;
      this.slingshot.updateTrajectory(
        this.showTrajectoryGuide,
        pouchPos,
        launchVelocity,
        GRAVITY_Y,
        this.chargeFraction,
        this.targets.getPreviewColliders(),
        activeRadius,
        inBoss ? (a, b, r) => this.boss!.findSegmentHit(a, b, r) : undefined
      );
      this.updateChargeHud();
      return;
    }

    if (this.isRebounding) {
      const displacement = this.pouchSpringPos.clone().sub(this.slingshot.restPouchPos);
      const springForce = displacement.multiplyScalar(-185);
      const dampingForce = this.pouchSpringVel.clone().multiplyScalar(-16);
      this.pouchSpringVel.addScaledVector(springForce.add(dampingForce), dt);
      this.pouchSpringPos.addScaledVector(this.pouchSpringVel, dt);
      this.slingshot.updatePouchVisual(this.pouchSpringPos, 0, false);

      if (
        this.pouchSpringPos.distanceTo(this.slingshot.restPouchPos) < 0.008 &&
        this.pouchSpringVel.length() < 0.05
      ) {
        this.pouchSpringPos.copy(this.slingshot.restPouchPos);
        this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);
        this.isRebounding = false;
      }
    }
  }

  private updateChargeHud(): void {
    const pct = Math.round(this.chargeFraction * 100);
    this.chargeFillEl.style.width = `${pct}%`;
    this.powerPctEl.textContent = `${pct}%`;
  }

  private updateStatsHud(): void {
    this.scoreEl.textContent = String(this.score);
    if (this.boss) {
      this.levelEl.textContent = 'BOSS';
      this.targetsLabelEl.textContent = 'TOWER DOWN';
      const pct = Math.round(this.boss.getKnockedFraction() * 100);
      this.targetsEl.textContent = `${pct}% / ${Math.round(BOSS_WIN_FRACTION * 100)}%`;
      if (this.bossBtn) this.bossBtn.textContent = 'Restart Boss';
    } else {
      this.levelEl.textContent = `${this.level} / ${TOTAL_LEVELS}`;
      this.targetsLabelEl.textContent = 'TARGETS';
      this.targetsEl.textContent = `${this.targets.getRemainingCount()} / ${this.targets.getTotalCount()}`;
      if (this.bossBtn) this.bossBtn.textContent = 'Boss Level';
    }
    this.streakEl.textContent = String(this.streak);
  }

  private showBanner(text: string, durationMs: number): void {
    if (this.bannerTimeout !== null) {
      window.clearTimeout(this.bannerTimeout);
    }
    this.bannerEl.textContent = text;
    this.bannerEl.setAttribute('aria-hidden', 'false');
    this.bannerEl.classList.add('visible');

    this.bannerTimeout = window.setTimeout(() => {
      this.bannerEl.classList.remove('visible');
      this.bannerEl.setAttribute('aria-hidden', 'true');
      this.bannerTimeout = null;
    }, durationMs);
  }

  public startNewGame(startInBoss = false): void {
    if (this.levelAdvanceTimer !== null) {
      window.clearTimeout(this.levelAdvanceTimer);
      this.levelAdvanceTimer = null;
    }

    this.cancelAim();
    this.isRebounding = false;
    this.clearProjectiles();
    this.particles.clear();
    this.disposeBoss();
    this.bossDefeated = false;
    this.applyCameraPose(LEVEL_CAMERA);

    this.score = 0;
    this.level = 1;
    this.streak = 0;
    this.lastScoredShotId = 0;
    this.reloadTimer = 0;
    this.slingshot.setBossAmmo(false);
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    if (startInBoss) {
      this.targets.clear();
      this.enterBossLevel();
      this.updateChargeHud();
      return;
    }

    const def = this.targets.spawnLevel(this.level);
    this.updateStatsHud();
    this.updateChargeHud();
    this.showBanner(`Level ${def.level}: ${def.name}`, 1800);
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const rawDt = Math.max(0, (now - this.lastTimestamp) / 1000);
      const frameDt = Math.min(0.05, rawDt);
      this.lastTimestamp = now;

      this.settingsUI.updateFps(rawDt);
      this.backdrop.update(frameDt);
      this.updateSlingshotAndAim(frameDt);

      this.physicsAccumulator += frameDt;
      while (this.physicsAccumulator >= this.fixedDt) {
        this.stepPhysics(this.fixedDt);
        this.physicsAccumulator -= this.fixedDt;
      }

      this.particles.update(frameDt);
      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.levelAdvanceTimer !== null) {
      window.clearTimeout(this.levelAdvanceTimer);
      this.levelAdvanceTimer = null;
    }
    if (this.bannerTimeout !== null) {
      window.clearTimeout(this.bannerTimeout);
      this.bannerTimeout = null;
    }

    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('keydown', this.onWindowKeyDown);
    window.removeEventListener('resize', this.onViewportResize);
    window.removeEventListener('orientationchange', this.onViewportResize);
    window.visualViewport?.removeEventListener('resize', this.onViewportResize);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.clearProjectiles();
    this.particles.clear();
    this.targets.clear();
    this.disposeBoss();
    this.backdrop.dispose();
    this.settingsUI.dispose();
    this.projectileGeo.dispose();
    this.projectileMat.dispose();
    this.bossProjectileGeo.dispose();
    this.bossProjectileMat.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.eventQueue.free();
    this.world.free();
  }
}
