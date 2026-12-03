import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { HitPrecisionTier, SoundEffects } from './audio';
import { ArenaBackdropHandle, buildArenaBackdrop } from './background';
import { BossTower } from './boss';
import { BOSS_TOWER } from './bossTower';
import { BOSS_PHYSICS_CONFIG } from './bossTowerTypes';
import { WATCHTOWER_BOSS } from './bossWatchtower';
import { generateEndlessWave } from './endless';
import {
  BossStageDefinition,
  FINAL_BOSS_STAGE_NUMBER,
  TOTAL_CAMPAIGN_STAGES,
  getCampaignStage,
} from './levels';
import { ShatterParticleSystem } from './particles';
import { PlayerSession, formatPlayTime } from './player';
import { ProgressionManager, StageRunResult } from './progression';
import { GameSettings, SettingsUI } from './settings';
import { SlingshotRig } from './slingshot';
import { DiskTarget, TargetManager } from './targets';
import { WindSample, WindSystem } from './wind';

interface Projectile {
  id: number;
  mesh: THREE.Mesh;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  prevPos: THREE.Vector3;
  age: number;
  preStepSpeed: number;
  hasHitTarget: boolean;
  missResolved: boolean;
  deflectedByShield: boolean;
  registeredBaseHit: boolean;
  hitTargetIds: Set<number>;
  grazedTargetIds: Set<number>;
  trailAccum: number;
  ghostSamples: THREE.Vector3[];
  ghostSamplingActive: boolean;
}

const GRAVITY_Y = -9.81;
const PROJECTILE_RADIUS = 0.18;
const MIN_PULL_Z = 0.35;
const MAX_PULL_Z = 1.95;
const MAX_CHARGE_SECONDS = 1.5;
const MIN_LAUNCH_SPEED = 18;
const MAX_LAUNCH_SPEED = 56;
const RELOAD_DELAY = 0.22;

/** Fraction of tower blocks that must be knocked down to defeat a fortified boss. */
const BOSS_WIN_FRACTION = 0.8;
const BOSS_PROJECTILE_DENSITY = 5.2;
const BOSS_POINTS_PER_BLOCK = 20;
const BOSS_DEFEAT_BONUS = 2500;

interface CameraPose {
  fov: number;
  minHorizontalFov: number;
  maxPortraitFov: number;
  portraitPullbackZ: number;
  portraitLookYOffset: number;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

// All poses are fixed behind the stationary slingshot; narrower tablet/phone screens widen FOV & pull back in Z.
const LEVEL_CAMERA: CameraPose = {
  fov: 52,
  minHorizontalFov: 60,
  maxPortraitFov: 74,
  portraitPullbackZ: 3.1,
  portraitLookYOffset: 0.35,
  position: new THREE.Vector3(0, 3.35, 6.0),
  lookAt: new THREE.Vector3(0, 2.65, -24),
};
const MID_BOSS_CAMERA: CameraPose = {
  fov: 62,
  minHorizontalFov: 60,
  maxPortraitFov: 76,
  portraitPullbackZ: 3.2,
  portraitLookYOffset: 0.75,
  position: new THREE.Vector3(0, 3.5, 8.2),
  lookAt: new THREE.Vector3(0, 6.2, -22),
};
const FINAL_BOSS_CAMERA: CameraPose = {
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
  private readonly wind = new WindSystem();
  private readonly settingsUI: SettingsUI;
  private readonly progression: ProgressionManager;
  private readonly playerSession: PlayerSession;

  private showTrajectoryGuide = true;
  private dynamicGuideWeaning = true;
  private stageGuideFraction = 1.0;
  private stageShowImpactMarker = true;
  private focusSlowMoTimer = 0;
  private activeCameraPose: CameraPose = LEVEL_CAMERA;
  private baseCameraPos = new THREE.Vector3();
  private baseCameraLookAt = new THREE.Vector3();
  private baseCameraFov = 52;

  // Juice: micro-hitstop, FOV punch, and Boss collapse camera shake
  private hitstopTimer = 0;
  private fovPunch = 0;
  private cameraShake = 0;
  private activeCallouts = 0;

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
  private latestShotId = 0;
  private lastShotGhostPoints: THREE.Vector3[] = [];

  // Boss Level state
  private boss: BossTower | null = null;
  private activeBossTwoStarShots = 5;
  private bossDefeated = false;

  // Endless Mastery Mode state
  private isEndlessMode = false;
  private endlessWave = 1;
  private endlessSeed = 1337;
  private endlessAdvanceTimer: number | null = null;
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

  // Per-stage & session metrics (infinite shots, tracked against Par for 1-3 stars)
  private totalScore = 0;
  private stageScore = 0;
  private level = 1;
  private stageName = '';
  private stageParShots = 5;
  private stageParBullseyes = 1;
  private stageShots = 0;
  private stageHits = 0;
  private stageBullseyes = 0;
  private stageDeadCenters = 0;
  private streak = 0;
  private stageMaxStreak = 0;
  private stageCleared = false;
  private summaryDelayTimer: number | null = null;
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
    if (e.key === 'Escape' && this.isAiming && !this.isAnyModalOpen()) {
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
  private readonly shotsEl: HTMLElement;
  private readonly streakEl: HTMLElement;
  private readonly streakPillEl: HTMLElement | null;
  private readonly chargePanelEl: HTMLElement;
  private readonly chargeFillEl: HTMLElement;
  private readonly powerPctEl: HTMLElement;
  private readonly barragePanelEl: HTMLElement | null;
  private readonly barrageFillEl: HTMLElement | null;
  private readonly barrageStatusEl: HTMLElement | null;
  private readonly windPillEl: HTMLElement | null;
  private readonly windArrowEl: HTMLElement | null;
  private readonly windSpeedEl: HTMLElement | null;
  private readonly bannerEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly stagesBtn: HTMLButtonElement | null;
  private readonly leaderboardBtn: HTMLButtonElement | null;
  private readonly cancelShotBtn: HTMLButtonElement | null;

  constructor(private readonly container: HTMLElement) {
    this.scoreEl = document.getElementById('score-value')!;
    this.levelEl = document.getElementById('level-value')!;
    this.targetsEl = document.getElementById('targets-value')!;
    this.targetsLabelEl = document.getElementById('targets-label')!;
    this.shotsEl = document.getElementById('shots-value')!;
    this.streakEl = document.getElementById('streak-value')!;
    this.streakPillEl = document.getElementById('streak-pill');
    this.chargePanelEl = document.getElementById('charge-panel')!;
    this.chargeFillEl = document.getElementById('charge-fill')!;
    this.powerPctEl = document.getElementById('power-pct')!;
    this.barragePanelEl = document.getElementById('barrage-panel');
    this.barrageFillEl = document.getElementById('barrage-fill');
    this.barrageStatusEl = document.getElementById('barrage-status');
    this.windPillEl = document.getElementById('wind-pill');
    this.windArrowEl = document.getElementById('wind-arrow');
    this.windSpeedEl = document.getElementById('wind-speed');
    this.bannerEl = document.getElementById('banner')!;
    this.resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;
    this.stagesBtn = document.getElementById('stages-btn') as HTMLButtonElement | null;
    this.leaderboardBtn = document.getElementById('leaderboard-btn') as HTMLButtonElement | null;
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

    // Persistent progression, Stage Select & End-of-Stage Summary UI
    this.progression = new ProgressionManager({
      onSelectStage: (stageNum) => {
        this.loadStage(stageNum, stageNum === 1);
      },
      onReplayStage: (stageNum) => {
        this.loadStage(stageNum, false);
      },
      onNextStage: (nextStageNum) => {
        this.loadStage(nextStageNum, nextStageNum === 1);
      },
      onStartEndless: () => {
        this.startEndlessMode();
      },
      onModalStateChange: (open) => {
        if (open && this.isAiming) {
          this.cancelAim();
        }
      },
    });
    this.slingshot.applyRankTheme(this.progression.getRank().title);

    // Device-tagged player identity, cloud save state & Top 10 active playtime leaderboard
    this.playerSession = new PlayerSession({
      getProfile: () => this.progression.getProfile(),
      getRank: () => this.progression.getRank(),
      onCloudProfileLoaded: (cloudProfile) => {
        const prevFrontier = this.progression.getCurrentFrontierStage();
        this.progression.mergeCloudProfile(cloudProfile);
        this.slingshot.applyRankTheme(this.progression.getRank().title);
        this.updateStagesButtonLabel();
        const newFrontier = this.progression.getCurrentFrontierStage();
        if (
          !this.isEndlessMode &&
          this.stageShots === 0 &&
          !this.isAiming &&
          (newFrontier !== prevFrontier || !this.progression.isStageUnlocked(this.level))
        ) {
          this.loadStage(newFrontier, true);
        }
      },
      onModalStateChange: (open) => {
        if (open && this.isAiming) {
          this.cancelAim();
        }
      },
      onPlayerUpdated: (username, playTimeSec) => {
        if (this.leaderboardBtn && username) {
          this.leaderboardBtn.title = `${username} · ${formatPlayTime(playTimeSec)}`;
        }
      },
    });

    this.bindEvents();
    void this.playerSession.init();

    // Respect `?stage=N`, `?boss`, or `?endless` ONLY if sequentially unlocked; otherwise start on active frontier stage
    const params = new URLSearchParams(window.location.search);
    const stageParam = params.get('stage');
    const bossParam = params.get('boss');
    const endlessParam = params.get('endless');
    const startInEndless =
      endlessParam !== null && endlessParam.toLowerCase() !== 'false' && endlessParam !== '0';
    const startInBoss =
      bossParam !== null && bossParam.toLowerCase() !== 'false' && bossParam !== '0';

    if (startInEndless) {
      this.startEndlessMode();
    } else if (startInBoss) {
      this.loadStage(FINAL_BOSS_STAGE_NUMBER, true);
    } else if (stageParam !== null && /^\d+$/.test(stageParam.trim())) {
      this.loadStage(Number.parseInt(stageParam.trim(), 10), true);
    } else {
      this.loadStage(this.progression.getCurrentFrontierStage(), true);
    }
  }

  private isAnyModalOpen(): boolean {
    return this.settingsUI.isOpen() || this.progression.isOpen() || this.playerSession.isOpen();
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
      effectiveFov = Math.min(pose.fov + 4, 78);
    }

    this.baseCameraFov = effectiveFov;
    this.baseCameraPos.set(pose.position.x, pose.position.y + extraLookY * 0.35, pose.position.z + extraZ);
    this.baseCameraLookAt.set(pose.lookAt.x, pose.lookAt.y + extraLookY, pose.lookAt.z);

    this.camera.aspect = aspect;
    this.camera.fov = this.baseCameraFov;
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.baseCameraLookAt);
    this.camera.updateProjectionMatrix();
  }

  private updateCameraEffects(dt: number): void {
    let dirty = false;

    if (this.fovPunch > 0.005) {
      this.fovPunch = Math.max(0, this.fovPunch - dt * 7.0);
      this.camera.fov = this.baseCameraFov + this.fovPunch;
      this.camera.updateProjectionMatrix();
      dirty = true;
    } else if (this.camera.fov !== this.baseCameraFov) {
      this.camera.fov = this.baseCameraFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.cameraShake > 0.002) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 0.75);
      const amp = this.cameraShake;
      this.camera.position.set(
        this.baseCameraPos.x + (Math.random() - 0.5) * 2 * amp,
        this.baseCameraPos.y + (Math.random() - 0.5) * 2 * amp,
        this.baseCameraPos.z
      );
      this.camera.lookAt(this.baseCameraLookAt);
      dirty = true;
    } else if (!dirty && !this.camera.position.equals(this.baseCameraPos)) {
      this.camera.position.copy(this.baseCameraPos);
      this.camera.lookAt(this.baseCameraLookAt);
    }
  }

  private applySettings(settings: GameSettings): void {
    this.audio.setEnabled(settings.audioEnabled);
    this.showTrajectoryGuide = settings.showTrajectoryGuide;
    this.dynamicGuideWeaning = settings.dynamicGuideWeaning;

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

  private updateWindHud(sample: WindSample): void {
    if (!this.windPillEl || !this.windArrowEl || !this.windSpeedEl) return;
    if (sample.speed < 0.2) {
      this.windPillEl.classList.add('is-hidden');
      return;
    }
    this.windPillEl.classList.remove('is-hidden');
    this.windPillEl.classList.toggle('is-gusting', sample.isGusting);
    const angleDeg = (Math.atan2(sample.z, sample.x) * 180) / Math.PI;
    this.windArrowEl.style.transform = `rotate(${angleDeg.toFixed(0)}deg)`;
    this.windSpeedEl.textContent = sample.speed.toFixed(1);
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.isAiming) this.cancelAim();
      this.showBanner('Graphics context lost — restoring...', 2500);
    });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.isAnyModalOpen()) return;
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
      this.slingshot.setGhostArcVisible(true);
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
      if (this.isAnyModalOpen()) {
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

    this.resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      if (this.isEndlessMode) {
        this.startEndlessMode();
      } else {
        this.loadStage(this.level, false);
      }
    });

    if (this.stagesBtn) {
      this.stagesBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (this.settingsUI.isOpen()) this.settingsUI.close();
        if (this.playerSession.isOpen()) this.playerSession.close();
        this.progression.openStageSelect(this.level, this.isEndlessMode);
      });
    }

    if (this.leaderboardBtn) {
      this.leaderboardBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        if (this.settingsUI.isOpen()) this.settingsUI.close();
        if (this.progression.isOpen()) this.progression.close();
        this.playerSession.openLeaderboard();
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
    this.slingshot.setGhostArcVisible(false);
    this.slingshot.setAmmoLoaded(false);
    this.reloadTimer = RELOAD_DELAY;

    // Kick off elastic rebound animation for empty pouch
    this.pouchSpringPos.copy(pouchPos);
    this.pouchSpringVel.set(0, 0, -18 - firedCharge * 16);
    this.isRebounding = true;

    this.stageShots += 1;
    this.spawnProjectile(pouchPos, launchVelocity);
    this.audio.playLaunch(firedCharge);

    this.holdDuration = 0;
    this.chargeFraction = 0;
    this.updateChargeHud();
    this.updateStatsHud();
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
    this.audio.stopDrawAudio();
    this.slingshot.setGhostArcVisible(false);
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
    const inBoss = this.boss !== null;
    const radius = inBoss ? BOSS_PHYSICS_CONFIG.projectileRadius : PROJECTILE_RADIUS;
    const density = inBoss ? BOSS_PROJECTILE_DENSITY : 3.2;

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

    const id = this.nextProjectileId++;
    this.latestShotId = id;
    this.lastShotGhostPoints = [origin.clone()];

    const proj: Projectile = {
      id,
      mesh,
      body,
      collider,
      prevPos: origin.clone(),
      age: 0,
      preStepSpeed: velocity.length(),
      hasHitTarget: false,
      missResolved: false,
      deflectedByShield: false,
      registeredBaseHit: false,
      hitTargetIds: new Set<number>(),
      grazedTargetIds: new Set<number>(),
      trailAccum: 0,
      ghostSamples: this.lastShotGhostPoints,
      ghostSamplingActive: true,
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

  private getStreakMultiplier(streakCount: number): number {
    if (streakCount >= 8) return 2.0;
    if (streakCount >= 5) return 1.5;
    if (streakCount >= 3) return 1.25;
    return 1.0;
  }

  private spawnFloatingCallout(
    worldPos: THREE.Vector3,
    text: string,
    variant: 'deadcenter' | 'bullseye' | 'solid' | 'graze' | 'armor' | 'resonator' | 'hazard'
  ): void {
    if (this.activeCallouts >= 8) return;

    const projected = worldPos.clone().project(this.camera);
    if (projected.z > 1) return;

    const { width, height } = this.getViewportDimensions();
    const sx = (projected.x * 0.5 + 0.5) * width;
    const sy = (-projected.y * 0.5 + 0.5) * height;

    const el = document.createElement('div');
    el.className = `floating-callout floating-callout--${variant}`;
    el.textContent = text;
    el.style.left = `${THREE.MathUtils.clamp(sx, 64, width - 64)}px`;
    el.style.top = `${THREE.MathUtils.clamp(sy, 72, height - 72)}px`;
    document.body.appendChild(el);
    this.activeCallouts++;

    window.setTimeout(() => {
      el.remove();
      this.activeCallouts = Math.max(0, this.activeCallouts - 1);
    }, 800);
  }

  private handleTargetHit(target: DiskTarget, projectile: Projectile, impactPoint: THREE.Vector3): void {
    if (target.destroyed || !target.isExposed || projectile.hitTargetIds.has(target.id)) return;
    projectile.hitTargetIds.add(target.id);

    const vel = projectile.body.linvel();
    const impactVelocity = new THREE.Vector3(vel.x, vel.y, vel.z);

    if (projectile.ghostSamplingActive) {
      projectile.ghostSamples.push(impactPoint.clone());
      projectile.ghostSamplingActive = false;
      if (projectile.id === this.latestShotId) {
        this.slingshot.setGhostArc(projectile.ghostSamples);
      }
    }

    // 1. Crimson Hazard decoy: resets streak & deducts 100 stage points (infinite shots remain!)
    if (target.kind === 'hazard') {
      this.particles.spawnDiskShatter(
        target.position.clone(),
        target.radius,
        impactPoint,
        impactVelocity,
        target.palette.shardColors,
        false
      );
      this.targets.destroyTarget(target);
      this.audio.playHazardHit();
      projectile.missResolved = true;
      this.streak = 0;
      const penalty = Math.min(this.stageScore, 100);
      this.stageScore -= penalty;
      this.totalScore = Math.max(0, this.totalScore - penalty);
      this.spawnFloatingCallout(impactPoint, 'HAZARD! -100', 'hazard');
      this.updateStatsHud();
      return;
    }

    // 2. Armored 2-HP disk: first hit cracks steel collar & exposes glowing molten core
    if (target.hp > 1 && this.targets.crackArmor(target)) {
      if (!projectile.hasHitTarget) {
        this.stageHits += 1;
      }
      projectile.hasHitTarget = true;
      projectile.missResolved = true;
      this.lastScoredShotId = Math.max(this.lastScoredShotId, projectile.id);
      this.streak += 1;
      this.stageMaxStreak = Math.max(this.stageMaxStreak, this.streak);

      const mult = this.getStreakMultiplier(this.streak);
      const marksmanMult = this.showTrajectoryGuide ? 1.0 : 1.25;
      const crackPts = Math.round(50 * mult * marksmanMult);
      this.stageScore += crackPts;
      this.totalScore += crackPts;

      this.particles.spawnArmorCrack(target.position.clone(), target.radius);
      this.audio.playArmorCrack();
      this.spawnFloatingCallout(impactPoint, `ARMOR CRACKED! +${crackPts}`, 'armor');
      this.updateStatsHud();
      return;
    }

    // 3. Standard / Cracked / Pop-Up / Resonator shatter
    // 4-tier precision ring scoring matching textures.ts visual bullseye rings
    const radialDist = Math.hypot(
      impactPoint.x - target.position.x,
      impactPoint.y - target.position.y
    );
    const ratio = radialDist / Math.max(0.01, target.radius);

    let tier: HitPrecisionTier;
    let ringBonus: number;
    if (ratio <= 0.2) {
      tier = 'deadcenter';
      ringBonus = 150;
    } else if (ratio <= 0.38) {
      tier = 'bullseye';
      ringBonus = 100;
    } else if (ratio <= 0.65) {
      tier = 'solid';
      ringBonus = 25;
    } else {
      tier = 'rim';
      ringBonus = 0;
    }

    const isBullseye = tier === 'deadcenter' || tier === 'bullseye';
    const isResonator = target.kind === 'resonator';
    const destroyedCenter = target.position.clone();

    this.particles.spawnDiskShatter(
      destroyedCenter,
      target.radius,
      impactPoint,
      impactVelocity,
      target.palette.shardColors,
      isBullseye || isResonator
    );
    this.targets.destroyTarget(target);

    if (!projectile.hasHitTarget) {
      this.stageHits += 1;
    }
    projectile.hasHitTarget = true;
    projectile.missResolved = true;

    this.lastScoredShotId = Math.max(this.lastScoredShotId, projectile.id);
    this.streak += 1;
    this.stageMaxStreak = Math.max(this.stageMaxStreak, this.streak);
    if (isBullseye) this.stageBullseyes += 1;
    if (tier === 'deadcenter') this.stageDeadCenters += 1;

    const mult = this.getStreakMultiplier(this.streak);
    const marksmanMult = this.showTrajectoryGuide ? 1.0 : 1.25;
    const earned = Math.round((target.points + ringBonus) * mult * marksmanMult);
    this.stageScore += earned;
    this.totalScore += earned;

    if (isResonator) {
      this.focusSlowMoTimer = 1.35;
      this.hitstopTimer = 0.035;
      this.fovPunch = 1.0;
      this.audio.playResonatorBlast();
      this.particles.spawnShockwave(destroyedCenter, 4.6, 0x34d399);

      // Emerald chain blast: shatters/cracks nearby required targets within 4.4 m!
      const nearby = this.targets.getTargetsWithinRadius(destroyedCenter, 4.4, target.id);
      let chainBonus = 0;
      for (const other of nearby) {
        if (other.destroyed) continue;
        if (other.hp > 1 && this.targets.crackArmor(other)) {
          this.particles.spawnArmorCrack(other.position.clone(), other.radius);
          chainBonus += 75;
        } else {
          const outVel = other.position.clone().sub(destroyedCenter).normalize().multiplyScalar(14);
          this.particles.spawnDiskShatter(
            other.position.clone(),
            other.radius,
            other.position.clone(),
            outVel,
            other.palette.shardColors,
            true
          );
          this.targets.destroyTarget(other);
          chainBonus += Math.round(other.points * mult * marksmanMult);
        }
      }
      if (chainBonus > 0) {
        this.stageScore += chainBonus;
        this.totalScore += chainBonus;
        this.spawnFloatingCallout(
          impactPoint,
          `CHAIN BLAST! +${earned + chainBonus}`,
          'resonator'
        );
      } else {
        this.spawnFloatingCallout(impactPoint, `FOCUS SLOW-MO! +${earned}`, 'resonator');
      }
    } else {
      this.audio.playShatter(tier, this.streak);

      // Sensory juice: 35ms hitstop + subtle FOV punch on Dead Center hits
      if (tier === 'deadcenter') {
        this.hitstopTimer = 0.035;
        this.fovPunch = 0.85;
        this.spawnFloatingCallout(
          impactPoint,
          `DEAD CENTER! +${earned}${mult > 1 ? ` (${mult}×)` : ''}`,
          'deadcenter'
        );
      } else if (tier === 'bullseye') {
        this.spawnFloatingCallout(
          impactPoint,
          `BULLSEYE! +${earned}${mult > 1 ? ` (${mult}×)` : ''}`,
          'bullseye'
        );
      } else {
        this.spawnFloatingCallout(
          impactPoint,
          `+${earned}${mult > 1 ? ` · ${mult}×` : ''}`,
          'solid'
        );
      }
    }

    this.updateStatsHud();

    // Stage / Endless wave cleared!
    if (this.targets.getRemainingCount() === 0 && !this.stageCleared) {
      this.stageCleared = true;
      this.audio.playWaveClear();

      if (this.isEndlessMode) {
        const parBonus = this.stageShots <= this.stageParShots ? 250 : 0;
        this.stageScore += parBonus;
        this.totalScore += parBonus;
        this.updateStatsHud();

        const rec = this.progression.recordEndlessWaveClear(
          this.endlessWave,
          this.totalScore,
          this.stageShots,
          this.stageHits,
          this.stageBullseyes,
          this.stageMaxStreak
        );
        this.playerSession.syncSaveStateNow();

        const suffix = parBonus > 0 ? ` · +${parBonus} PAR BONUS!` : rec.isNewBestWave ? ' · NEW RECORD!' : '';
        this.showBanner(`Endless Wave ${this.endlessWave} Cleared!${suffix}`, 1500);
        this.endlessAdvanceTimer = window.setTimeout(() => {
          this.endlessAdvanceTimer = null;
          this.loadEndlessWave(this.endlessWave + 1);
        }, 1600);
      } else {
        this.showBanner(`Stage ${this.level} Cleared!`, 1100);
        this.scheduleStageSummary(850);
      }
    }
  }

  private scheduleStageSummary(delayMs: number): void {
    if (this.summaryDelayTimer !== null) {
      window.clearTimeout(this.summaryDelayTimer);
    }
    const isBoss = this.boss !== null;
    const run: StageRunResult = {
      stageNumber: this.level,
      isBoss,
      stageName: this.stageName,
      score: this.stageScore,
      shotsTaken: Math.max(1, this.stageShots),
      hits: isBoss ? this.stageShots : this.stageHits,
      bullseyes: this.stageBullseyes,
      deadCenters: this.stageDeadCenters,
      maxStreak: this.stageMaxStreak,
      parShots: this.stageParShots,
      parBullseyes: this.stageParBullseyes,
      twoStarShots: isBoss ? this.activeBossTwoStarShots : undefined,
    };

    const evaluation = this.progression.recordStageClear(run);
    this.slingshot.applyRankTheme(evaluation.rank.title);
    this.playerSession.syncSaveStateNow();
    this.updateStagesButtonLabel();

    this.summaryDelayTimer = window.setTimeout(() => {
      this.summaryDelayTimer = null;
      if (this.isAiming) this.cancelAim();
      this.progression.showStageSummary(run, evaluation);
    }, delayMs);
  }

  private enterBossStage(stageDef: BossStageDefinition): void {
    this.cancelAim();
    this.isRebounding = false;
    this.isEndlessMode = false;
    this.clearProjectiles();
    this.particles.clear();
    this.targets.clear();
    this.disposeBoss();
    this.slingshot.clearGhostArc();
    this.lastShotGhostPoints = [];

    this.level = stageDef.level;
    this.stageName = stageDef.name;
    this.stageParShots = stageDef.parShots;
    this.stageParBullseyes = 0;
    this.activeBossTwoStarShots = stageDef.twoStarShots;
    this.stageGuideFraction = stageDef.guideFraction;
    this.stageShowImpactMarker = stageDef.showImpactMarker;
    this.focusSlowMoTimer = 0;

    this.wind.setConfig(stageDef.wind);
    const bossWind = this.wind.getSample();
    this.backdrop.setWind(bossWind.x, bossWind.z);
    this.updateWindHud(bossWind);

    this.stageScore = 0;
    this.stageShots = 0;
    this.stageHits = 0;
    this.stageBullseyes = 0;
    this.stageDeadCenters = 0;
    this.stageMaxStreak = this.streak;
    this.stageCleared = false;
    this.bossDefeated = false;
    this.reloadTimer = 0;

    this.slingshot.setBossAmmo(true);
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    const towerDef = stageDef.bossId === 'watchtower' ? WATCHTOWER_BOSS : BOSS_TOWER;
    this.boss = new BossTower(this.scene, this.world, towerDef);
    this.applyCameraPose(stageDef.bossId === 'watchtower' ? MID_BOSS_CAMERA : FINAL_BOSS_CAMERA);
    this.updateStatsHud();
    this.updateChargeHud();
    this.showBanner(`${stageDef.bossLabel}: ${stageDef.name}`, 2400);
  }

  private disposeBoss(): void {
    if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
  }

  private updateBarrageHud(): void {
    if (!this.barragePanelEl || !this.barrageFillEl || !this.barrageStatusEl) return;
    if (!this.boss) {
      this.barragePanelEl.classList.add('is-hidden');
      this.barragePanelEl.classList.remove('is-broken');
      return;
    }

    this.barragePanelEl.classList.remove('is-hidden');
    const broken = this.boss.isFoundationBroken();
    this.barragePanelEl.classList.toggle('is-broken', broken);
    const pct = Math.round(this.boss.getBarrageStrainFraction() * 100);
    this.barrageFillEl.style.width = `${pct}%`;
    this.barrageStatusEl.textContent = this.boss.getBarrageText();
  }

  private handleFootingHit(proj: Projectile): void {
    if (!this.boss || proj.registeredBaseHit) return;
    proj.registeredBaseHit = true;

    const p = proj.body.translation();
    const hitPos = new THREE.Vector3(p.x, p.y, p.z);
    const outcome = this.boss.registerBaseImpact(hitPos, proj.preStepSpeed);

    if (outcome === 'too-weak') {
      this.audio.playShieldDeflect();
      this.particles.spawnRimGraze(hitPos, new THREE.Vector3(0, 0.4, 1).normalize(), false);
      this.spawnFloatingCallout(hitPos, 'DRAW HARDER!', 'graze');
    } else if (outcome === 'strained') {
      this.audio.playArmorCrack();
      this.particles.spawnArmorCrack(hitPos, 0.9);
      this.cameraShake = Math.max(this.cameraShake, 0.09);
      this.spawnFloatingCallout(hitPos, `STRAIN ${this.boss.getBarrageText()}`, 'armor');
    } else if (outcome === 'shattered') {
      this.audio.playExplosion();
      this.particles.spawnDiskShatter(
        hitPos,
        1.6,
        hitPos,
        new THREE.Vector3(0, 5, -6),
        [0xf97316, 0xfef08a, 0x94a3b8, 0x334155],
        true
      );
      this.particles.spawnShockwave(hitPos, 6.2, 0xf97316);
      this.cameraShake = 0.3;
      this.fovPunch = 1.1;
      this.showBanner('Footings Unrooted! Tower Collapsing!', 1800);
      this.spawnFloatingCallout(hitPos, 'FOOTINGS UNROOTED!', 'deadcenter');
    }
    this.updateBarrageHud();
  }

  private updateBoss(dt: number): void {
    if (!this.boss) return;
    const { newlyKnocked, foundationStabilized } = this.boss.update(dt);
    this.updateBarrageHud();

    if (foundationStabilized && !this.bossDefeated) {
      this.audio.playShieldDeflect();
      this.showBanner('Footings Re-Stabilized! Barrage Faster!', 1300);
    }

    if (newlyKnocked > 0 && !this.bossDefeated) {
      const gained = newlyKnocked * BOSS_POINTS_PER_BLOCK;
      this.stageScore += gained;
      this.totalScore += gained;
      this.audio.playBlockImpact(newlyKnocked);
      if (newlyKnocked >= 2) {
        this.cameraShake = Math.min(0.26, this.cameraShake + newlyKnocked * 0.016);
      }
      this.updateStatsHud();
    }

    if (!this.bossDefeated && this.boss.getKnockedFraction() >= BOSS_WIN_FRACTION) {
      this.bossDefeated = true;
      this.stageCleared = true;
      this.stageScore += BOSS_DEFEAT_BONUS;
      this.totalScore += BOSS_DEFEAT_BONUS;
      this.cameraShake = 0.24;
      this.updateStatsHud();
      this.audio.playWaveClear();
      this.showBanner(
        `${this.stageName} Toppled in ${this.stageShots} shot${this.stageShots === 1 ? '' : 's'}!`,
        1750
      );
      this.scheduleStageSummary(1850);
    }
  }

  private checkSweptTargetHits(): void {
    const activeTargets = this.targets.getActiveTargets();
    if (activeTargets.length === 0) return;

    for (const proj of this.projectiles) {
      if (proj.deflectedByShield) continue;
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
        const dist = Math.hypot(dx, dy);
        const hitRadius = target.radius + PROJECTILE_RADIUS;

        if (dist <= hitRadius) {
          this.handleTargetHit(target, proj, new THREE.Vector3(hitX, hitY, target.position.z));
          continue;
        }

        // Near-miss rim-graze feedback ("SO CLOSE!" / "GRAZE!") on non-hazard targets
        const grazeRadius = hitRadius + 0.55;
        if (target.kind !== 'hazard' && dist <= grazeRadius && !proj.grazedTargetIds.has(target.id)) {
          proj.grazedTargetIds.add(target.id);
          const isRazorClose = dist <= hitRadius + 0.22;
          const nx = dist > 0.001 ? dx / dist : 1;
          const ny = dist > 0.001 ? dy / dist : 0;
          const rimPoint = new THREE.Vector3(
            target.position.x + nx * target.radius,
            target.position.y + ny * target.radius,
            target.position.z + 0.1
          );
          const rimNormal = new THREE.Vector3(nx, ny, 0.2).normalize();

          this.targets.triggerWobble(target, dx, dy);
          this.particles.spawnRimGraze(rimPoint, rimNormal, isRazorClose);
          this.audio.playNearMiss(isRazorClose);
          this.spawnFloatingCallout(rimPoint, isRazorClose ? 'SO CLOSE!' : 'GRAZE!', 'graze');
        }
      }
    }
  }

  private resolveMissForProjectile(proj: Projectile): void {
    if (proj.missResolved || proj.hasHitTarget || this.boss !== null || this.stageCleared) return;
    proj.missResolved = true;
    if (proj.id > this.lastScoredShotId && this.streak > 0) {
      this.streak = 0;
      this.updateStatsHud();
    }
  }

  private stepPhysics(dt: number): void {
    const targetDt = this.focusSlowMoTimer > 0 ? dt * 0.42 : dt;
    this.targets.update(targetDt);

    // Apply live diegetic wind acceleration to airborne projectiles
    const windSample = this.wind.getSample();
    if (windSample.speed > 0.05) {
      for (const proj of this.projectiles) {
        const pos = proj.body.translation();
        if (pos.y > 0.3 && !proj.hasHitTarget && !proj.deflectedByShield) {
          const v = proj.body.linvel();
          proj.body.setLinvel(
            { x: v.x + windSample.x * dt, y: v.y, z: v.z + windSample.z * dt },
            true
          );
        }
      }
    }

    // Record pre-step speed on projectiles so boss footing impacts measure true incoming velocity
    for (const proj of this.projectiles) {
      const v = proj.body.linvel();
      proj.preStepSpeed = Math.hypot(v.x, v.y, v.z);
    }

    this.world.timestep = dt;
    this.world.step(this.eventQueue);

    // Process Rapier collision events between projectiles, targets, shields, and rigid boss footings
    this.eventQueue.drainCollisionEvents((handle1, handle2, started) => {
      if (!started) return;

      // Rigid boss footing barrage check
      if (this.boss) {
        if (this.boss.isFootingCollider(handle1)) {
          const p2 = this.projectileByCollider.get(handle2);
          if (p2) this.handleFootingHit(p2);
          return;
        }
        if (this.boss.isFootingCollider(handle2)) {
          const p1 = this.projectileByCollider.get(handle1);
          if (p1) this.handleFootingHit(p1);
          return;
        }
      }

      // Shield baffle deflection check
      if (this.targets.isShieldCollider(handle1)) {
        const p2 = this.projectileByCollider.get(handle2);
        if (p2 && !p2.deflectedByShield) {
          p2.deflectedByShield = true;
          const pos = this.targets.getShieldPosition(handle1) ?? p2.mesh.position.clone();
          this.audio.playShieldDeflect();
          this.particles.spawnRimGraze(pos, new THREE.Vector3(0, 0.5, 1).normalize(), true);
          this.spawnFloatingCallout(pos, 'BLOCKED!', 'armor');
        }
        return;
      }
      if (this.targets.isShieldCollider(handle2)) {
        const p1 = this.projectileByCollider.get(handle1);
        if (p1 && !p1.deflectedByShield) {
          p1.deflectedByShield = true;
          const pos = this.targets.getShieldPosition(handle2) ?? p1.mesh.position.clone();
          this.audio.playShieldDeflect();
          this.particles.spawnRimGraze(pos, new THREE.Vector3(0, 0.5, 1).normalize(), true);
          this.spawnFloatingCallout(pos, 'BLOCKED!', 'armor');
        }
        return;
      }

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

    // Swept hit + near-miss graze checks
    this.checkSweptTargetHits();

    // Boss tower: sync blocks, detonate oil casks, track knockdowns, and check win condition
    this.updateBoss(dt);

    const deepestTargetZ = this.boss === null ? this.targets.getDeepestTargetZ() : -46;
    const inBoss = this.boss !== null;

    // Sync projectile visuals, comet trails, ghost arc sampling & immediate miss resolution
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.age += dt;
      const t = proj.body.translation();
      const r = proj.body.rotation();
      proj.mesh.position.set(t.x, t.y, t.z);
      proj.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      proj.prevPos.set(t.x, t.y, t.z);

      // Comet trail & ghost arc sampling while airborne
      proj.trailAccum += dt;
      if (proj.trailAccum >= 0.038) {
        proj.trailAccum = 0;
        if (proj.age < 1.8 && t.y > 0.28) {
          this.particles.spawnTrailPuff(proj.mesh.position, inBoss);
        }
        if (proj.ghostSamplingActive) {
          if (proj.ghostSamples.length < 32 && t.y > 0.24 && t.z > -52) {
            proj.ghostSamples.push(proj.mesh.position.clone());
            if (proj.id === this.latestShotId) {
              this.slingshot.setGhostArc(proj.ghostSamples);
            }
          } else {
            proj.ghostSamplingActive = false;
            if (proj.id === this.latestShotId) {
              this.slingshot.setGhostArc(proj.ghostSamples);
            }
          }
        }
      }

      // Immediately resolve missed shots once they pass the deepest active target or hit the ground
      if (!proj.missResolved && !proj.hasHitTarget && !inBoss) {
        if (t.z < deepestTargetZ - 3.0 || (t.y <= PROJECTILE_RADIUS + 0.08 && proj.age > 0.3)) {
          this.resolveMissForProjectile(proj);
        }
      }

      if (proj.age > 5.5 || t.z < -110 || t.y < -10) {
        this.resolveMissForProjectile(proj);
        this.removeProjectileAt(i);
      }
    }
  }

  private updateSlingshotAndAim(dt: number): void {
    if (this.isAiming && this.isAnyModalOpen()) {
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
      this.audio.updateDrawAudio(this.chargeFraction);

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
      const effGuideFraction = this.dynamicGuideWeaning ? this.stageGuideFraction : 1.0;
      const effImpactMarker = this.dynamicGuideWeaning ? this.stageShowImpactMarker : true;
      this.slingshot.updateTrajectory(
        this.showTrajectoryGuide,
        pouchPos,
        launchVelocity,
        GRAVITY_Y,
        this.chargeFraction,
        this.targets.getPreviewColliders(),
        activeRadius,
        inBoss ? (a, b, r) => this.boss!.findSegmentHit(a, b, r) : undefined,
        effGuideFraction,
        effImpactMarker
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

  private updateStagesButtonLabel(): void {
    if (!this.stagesBtn) return;
    const rank = this.progression.getRank();
    this.stagesBtn.textContent = `Stages (${rank.totalStars}★)`;
  }

  private updateStatsHud(): void {
    this.scoreEl.textContent = String(this.totalScore);
    if (this.boss) {
      this.levelEl.textContent = `S${this.level} BOSS`;
      this.targetsLabelEl.textContent = 'TOWER DOWN';
      const pct = Math.round(this.boss.getKnockedFraction() * 100);
      this.targetsEl.textContent = `${pct}% / ${Math.round(BOSS_WIN_FRACTION * 100)}%`;
    } else if (this.isEndlessMode) {
      this.levelEl.textContent = `∞ W${this.endlessWave}`;
      this.targetsLabelEl.textContent = 'TARGETS';
      this.targetsEl.textContent = `${this.targets.getRemainingCount()} / ${this.targets.getTotalCount()}`;
    } else {
      this.levelEl.textContent = `${this.level} / ${TOTAL_CAMPAIGN_STAGES}`;
      this.targetsLabelEl.textContent = 'TARGETS';
      this.targetsEl.textContent = `${this.targets.getRemainingCount()} / ${this.targets.getTotalCount()}`;
    }

    this.shotsEl.textContent = `${this.stageShots} / ${this.stageParShots}`;
    this.shotsEl.classList.toggle('is-over-par', this.stageShots > this.stageParShots);

    const mult = this.getStreakMultiplier(this.streak);
    this.streakEl.textContent = mult > 1 ? `${this.streak} (${mult}×)` : String(this.streak);
    this.streakPillEl?.classList.toggle('is-hot-streak', this.streak >= 3);
    this.updateBarrageHud();
    this.updateStagesButtonLabel();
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

  public startEndlessMode(): void {
    if (!this.progression.isEndlessUnlocked()) {
      const allowed = this.progression.getHighestUnlockedStage();
      this.loadStage(allowed, true);
      this.showBanner(
        `🔒 Endless Mode locked — clear all ${TOTAL_CAMPAIGN_STAGES} stages in order first!`,
        2400
      );
      return;
    }

    if (this.summaryDelayTimer !== null) {
      window.clearTimeout(this.summaryDelayTimer);
      this.summaryDelayTimer = null;
    }
    if (this.endlessAdvanceTimer !== null) {
      window.clearTimeout(this.endlessAdvanceTimer);
      this.endlessAdvanceTimer = null;
    }
    this.progression.close();

    this.isEndlessMode = true;
    this.endlessWave = 1;
    this.endlessSeed = Math.floor(Date.now() % 100000);
    this.totalScore = 0;
    this.streak = 0;
    this.lastScoredShotId = 0;

    this.loadEndlessWave(1);
  }

  private loadEndlessWave(waveNumber: number): void {
    this.cancelAim();
    this.isRebounding = false;
    this.clearProjectiles();
    this.particles.clear();
    this.disposeBoss();
    this.slingshot.clearGhostArc();
    this.lastShotGhostPoints = [];

    this.endlessWave = waveNumber;
    this.bossDefeated = false;
    this.stageCleared = false;
    this.stageScore = 0;
    this.stageShots = 0;
    this.stageHits = 0;
    this.stageBullseyes = 0;
    this.stageDeadCenters = 0;
    this.stageMaxStreak = this.streak;
    this.reloadTimer = 0;

    this.applyCameraPose(LEVEL_CAMERA);
    this.slingshot.setBossAmmo(false);
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    const def = generateEndlessWave(waveNumber, this.endlessSeed);
    this.targets.spawnDefinition(def);
    this.stageName = def.name;
    this.stageParShots = def.parShots;
    this.stageParBullseyes = def.parBullseyes;
    this.stageGuideFraction = def.guideFraction;
    this.stageShowImpactMarker = def.showImpactMarker;
    this.focusSlowMoTimer = 0;

    this.wind.setConfig(def.wind);
    const windSample = this.wind.getSample();
    this.backdrop.setWind(windSample.x, windSample.z);
    this.updateWindHud(windSample);

    this.updateStatsHud();
    this.updateChargeHud();
    this.showBanner(`Endless Wave ${waveNumber} · Par ${def.parShots}`, 1700);
  }

  public loadStage(stageNumber: number, resetSessionScore = false): void {
    const safeNum = Number.isFinite(stageNumber) ? Math.floor(stageNumber) : 1;
    const requested = THREE.MathUtils.clamp(safeNum, 1, TOTAL_CAMPAIGN_STAGES);
    if (!this.progression.isStageUnlocked(requested)) {
      const allowed = this.progression.getHighestUnlockedStage();
      this.loadStage(allowed, resetSessionScore);
      this.showBanner(
        `🔒 Stage ${requested} locked — complete Stage ${allowed} first!`,
        2300
      );
      return;
    }

    if (this.summaryDelayTimer !== null) {
      window.clearTimeout(this.summaryDelayTimer);
      this.summaryDelayTimer = null;
    }
    if (this.endlessAdvanceTimer !== null) {
      window.clearTimeout(this.endlessAdvanceTimer);
      this.endlessAdvanceTimer = null;
    }
    this.progression.close();
    this.isEndlessMode = false;

    if (resetSessionScore) {
      this.totalScore = 0;
      this.streak = 0;
      this.lastScoredShotId = 0;
    }

    const stageDef = getCampaignStage(stageNumber);
    if (stageDef.stageType === 'boss') {
      this.enterBossStage(stageDef);
      return;
    }

    this.cancelAim();
    this.isRebounding = false;
    this.clearProjectiles();
    this.particles.clear();
    this.disposeBoss();
    this.slingshot.clearGhostArc();
    this.lastShotGhostPoints = [];

    this.level = stageDef.level;
    this.bossDefeated = false;
    this.stageCleared = false;
    this.stageScore = 0;
    this.stageShots = 0;
    this.stageHits = 0;
    this.stageBullseyes = 0;
    this.stageDeadCenters = 0;
    this.stageMaxStreak = this.streak;
    this.reloadTimer = 0;

    this.applyCameraPose(LEVEL_CAMERA);
    this.slingshot.setBossAmmo(false);
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    this.targets.spawnDefinition(stageDef);
    this.stageName = stageDef.name;
    this.stageParShots = stageDef.parShots;
    this.stageParBullseyes = stageDef.parBullseyes;
    this.stageGuideFraction = stageDef.guideFraction;
    this.stageShowImpactMarker = stageDef.showImpactMarker;
    this.focusSlowMoTimer = 0;

    this.wind.setConfig(stageDef.wind);
    const windSample = this.wind.getSample();
    this.backdrop.setWind(windSample.x, windSample.z);
    this.updateWindHud(windSample);

    this.updateStatsHud();
    this.updateChargeHud();
    this.showBanner(`Stage ${stageDef.level}: ${stageDef.name} · Par ${stageDef.parShots}`, 1900);
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const rawDt = Math.max(0, (now - this.lastTimestamp) / 1000);
      const frameDt = Math.min(0.05, rawDt);
      this.lastTimestamp = now;

      if (this.focusSlowMoTimer > 0) {
        this.focusSlowMoTimer = Math.max(0, this.focusSlowMoTimer - frameDt);
      }

      const windSample = this.wind.update(frameDt);
      this.backdrop.setWind(windSample.x, windSample.z);
      this.particles.updateWindStreaks(frameDt, windSample.x, windSample.z);
      this.updateWindHud(windSample);

      this.playerSession.tickActiveTime(frameDt, this.isAnyModalOpen());
      this.settingsUI.updateFps(rawDt);
      this.backdrop.update(frameDt);
      this.updateSlingshotAndAim(frameDt);
      this.updateCameraEffects(frameDt);

      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - frameDt);
      } else {
        this.physicsAccumulator += frameDt;
        while (this.physicsAccumulator >= this.fixedDt) {
          this.stepPhysics(this.fixedDt);
          this.physicsAccumulator -= this.fixedDt;
        }
        this.particles.update(frameDt);
      }

      this.renderer.render(this.scene, this.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.audio.stopDrawAudio();

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.summaryDelayTimer !== null) {
      window.clearTimeout(this.summaryDelayTimer);
      this.summaryDelayTimer = null;
    }
    if (this.endlessAdvanceTimer !== null) {
      window.clearTimeout(this.endlessAdvanceTimer);
      this.endlessAdvanceTimer = null;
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
    this.progression.dispose();
    this.playerSession.dispose();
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
