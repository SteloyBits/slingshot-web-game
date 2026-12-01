import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { SoundEffects } from './audio';
import { ShatterParticleSystem } from './particles';
import { SlingshotRig } from './slingshot';
import { DiskTarget, TargetManager } from './targets';
import { createRangeGroundTexture } from './textures';

interface Projectile {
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

export class SlingshotGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;

  private readonly slingshot: SlingshotRig;
  private readonly targets: TargetManager;
  private readonly particles: ShatterParticleSystem;
  private readonly audio = new SoundEffects();

  private readonly projectiles: Projectile[] = [];
  private readonly projectileByCollider = new Map<number, Projectile>();
  private readonly projectileGeo = new THREE.SphereGeometry(PROJECTILE_RADIUS, 20, 20);
  private readonly projectileMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.24,
    metalness: 0.78,
  });

  // Aiming & Z-draw charge state
  private isAiming = false;
  private activePointerId: number | null = null;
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
  private readonly aimPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 24);

  // Score / wave state
  private score = 0;
  private wave = 1;
  private streak = 0;
  private waveAdvanceTimer: number | null = null;
  private bannerTimeout: number | null = null;

  // Loop timing
  private lastTimestamp = 0;
  private physicsAccumulator = 0;
  private readonly fixedDt = 1 / 60;

  // HUD elements
  private readonly scoreEl: HTMLElement;
  private readonly waveEl: HTMLElement;
  private readonly targetsEl: HTMLElement;
  private readonly streakEl: HTMLElement;
  private readonly chargePanelEl: HTMLElement;
  private readonly chargeFillEl: HTMLElement;
  private readonly powerPctEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly resetBtn: HTMLButtonElement;

  constructor(private readonly container: HTMLElement) {
    this.scoreEl = document.getElementById('score-value')!;
    this.waveEl = document.getElementById('wave-value')!;
    this.targetsEl = document.getElementById('targets-value')!;
    this.streakEl = document.getElementById('streak-value')!;
    this.chargePanelEl = document.getElementById('charge-panel')!;
    this.chargeFillEl = document.getElementById('charge-fill')!;
    this.powerPctEl = document.getElementById('power-pct')!;
    this.bannerEl = document.getElementById('banner')!;
    this.resetBtn = document.getElementById('reset-btn') as HTMLButtonElement;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    // Scene & Fixed Camera behind the stationary slingshot
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8bc6ec);
    this.scene.fog = new THREE.FogExp2(0x9fd0ee, 0.0085);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 240);
    this.camera.position.set(0, 3.35, 6.0);
    this.camera.lookAt(0, 2.65, -24);

    // Rapier 3D Physics World
    this.world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
    this.eventQueue = new RAPIER.EventQueue(true);

    this.buildEnvironment();

    // Game subsystems
    this.slingshot = new SlingshotRig(this.scene);
    this.pouchSpringPos.copy(this.slingshot.restPouchPos);
    this.targets = new TargetManager(this.scene, this.world);
    this.particles = new ShatterParticleSystem(this.scene);

    this.bindEvents();
    this.startNewGame();
  }

  private buildEnvironment(): void {
    // Hemisphere ambient + warm afternoon sun
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3f6212, 0.85);
    this.scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.2);
    sunLight.position.set(16, 28, 14);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 95;
    sunLight.shadow.camera.left = -28;
    sunLight.shadow.camera.right = 28;
    sunLight.shadow.camera.top = 28;
    sunLight.shadow.camera.bottom = -28;
    sunLight.shadow.bias = -0.0005;
    this.scene.add(sunLight);

    // Subtle sky gradient dome
    const skyGeo = new THREE.SphereGeometry(140, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x2563eb) },
        horizonColor: { value: new THREE.Color(0xbfe3f7) },
        bottomColor: { value: new THREE.Color(0xe2e8f0) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(h, 0.62))
            : mix(horizonColor, bottomColor, min(1.0, -h * 4.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Shooting range turf ground
    const groundTex = createRangeGroundTexture();
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.MeshStandardMaterial({
        map: groundTex,
        roughness: 0.94,
        metalness: 0.0,
      })
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(0, 0, -40);
    groundMesh.receiveShadow = true;
    this.scene.add(groundMesh);

    // Rapier static ground collider
    const groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, -40));
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(90, 0.5, 90).setRestitution(0.48).setFriction(0.6),
      groundBody
    );

    // Distance yardage lines across the range
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
    });
    for (const z of [-15, -25, -35, -45]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(24, 0.16), lineMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.02, z);
      this.scene.add(strip);
    }

    // Side fence rails framing the range corridor
    const postMat = new THREE.MeshStandardMaterial({ color: 0x785032, roughness: 0.85 });
    const postGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.35, 8);
    const railGeo = new THREE.BoxGeometry(0.12, 0.12, 6);
    for (const side of [-13.5, 13.5]) {
      for (let z = -4; z >= -52; z -= 6) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(side, 0.67, z);
        post.castShadow = true;
        post.receiveShadow = true;
        this.scene.add(post);

        if (z > -52) {
          const rail = new THREE.Mesh(railGeo, postMat);
          rail.position.set(side, 1.05, z - 3);
          rail.castShadow = true;
          this.scene.add(rail);
        }
      }
    }

    // Distant earthy backstop berm behind the targets
    const bermMat = new THREE.MeshStandardMaterial({ color: 0x5c6f46, roughness: 0.96 });
    const berm = new THREE.Mesh(new THREE.BoxGeometry(90, 9, 10), bermMat);
    berm.position.set(0, 3.2, -64);
    berm.receiveShadow = true;
    this.scene.add(berm);

    // Stylized pine trees flanking the range background for depth
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x265432, roughness: 0.85 });
    const treePositions: Array<[number, number, number]> = [
      [-19, -18, 1.0],
      [-23, -30, 1.25],
      [-18, -42, 1.1],
      [-25, -52, 1.4],
      [19, -20, 1.05],
      [24, -33, 1.3],
      [18, -45, 1.15],
      [26, -54, 1.35],
    ];
    for (const [tx, tz, scale] of treePositions) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.36, 2.2, 8), trunkMat);
      trunk.position.y = 1.1;
      trunk.castShadow = true;
      const cone1 = new THREE.Mesh(new THREE.ConeGeometry(1.75, 4.2, 9), foliageMat);
      cone1.position.y = 3.8;
      cone1.castShadow = true;
      const cone2 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.4, 9), foliageMat);
      cone2.position.y = 5.6;
      cone2.castShadow = true;
      tree.add(trunk, cone1, cone2);
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(scale);
      this.scene.add(tree);
    }
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlock();
      if (e.button === 2) {
        if (this.isAiming) this.cancelAim();
        return;
      }
      if (e.button !== 0 || this.reloadTimer > 0) return;

      canvas.setPointerCapture(e.pointerId);
      this.activePointerId = e.pointerId;
      this.isAiming = true;
      this.isRebounding = false;
      this.holdDuration = 0;
      this.chargeFraction = 0;
      this.updateAimFromPointer(e.clientX, e.clientY);
      this.chargePanelEl.classList.add('active');
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!this.isAiming || e.pointerId !== this.activePointerId) return;
      this.updateAimFromPointer(e.clientX, e.clientY);
    });

    const handleRelease = (e: PointerEvent) => {
      if (!this.isAiming || e.pointerId !== this.activePointerId) return;
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
      this.fireShot();
    };

    canvas.addEventListener('pointerup', handleRelease);
    canvas.addEventListener('pointercancel', () => {
      if (this.isAiming) this.cancelAim();
    });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isAiming) {
        this.cancelAim();
      }
    });

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
    });

    this.resetBtn.addEventListener('click', () => {
      this.startNewGame();
    });
  }

  private updateAimFromPointer(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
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
    // Cast ray from fixed camera through dragged pointer coordinates to set X & Y aim
    this.raycaster.setFromCamera(this.aimNdc, this.camera);
    const aimTarget = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.aimPlane, aimTarget);
    if (!hit) {
      aimTarget.set(this.aimNdc.x * 14, 2.8 + this.aimNdc.y * 8, -24);
    }

    aimTarget.x = THREE.MathUtils.clamp(aimTarget.x, -18, 18);
    aimTarget.y = THREE.MathUtils.clamp(aimTarget.y, 0.9, 17.5);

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
    this.isAiming = false;
    this.activePointerId = null;
    this.holdDuration = 0;
    this.chargeFraction = 0;
    this.chargePanelEl.classList.remove('active');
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
    const mesh = new THREE.Mesh(this.projectileGeo, this.projectileMat);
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

    const colliderDesc = RAPIER.ColliderDesc.ball(PROJECTILE_RADIUS)
      .setRestitution(0.52)
      .setFriction(0.45)
      .setDensity(3.2)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const collider = this.world.createCollider(colliderDesc, body);

    const proj: Projectile = {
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
    this.streak += 1;
    const streakBonus = Math.min(5, this.streak - 1) * 25;
    const earned = target.points + (isBullseye ? 100 : 0) + streakBonus;
    this.score += earned;

    if (isBullseye) {
      this.showBanner(`Bullseye! +${earned}`, 950);
    }

    this.updateStatsHud();

    // Advance to next wave when all circular disk targets are shattered
    if (this.targets.getRemainingCount() === 0 && this.waveAdvanceTimer === null) {
      this.audio.playWaveClear();
      this.showBanner(`Wave ${this.wave} Cleared!`, 1600);
      this.waveAdvanceTimer = window.setTimeout(() => {
        this.waveAdvanceTimer = null;
        this.wave += 1;
        this.targets.spawnWave(this.wave);
        this.updateStatsHud();
        this.showBanner(`Wave ${this.wave}`, 1100);
      }, 1500);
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
        if (!proj.hasHitTarget && this.streak > 0) {
          this.streak = 0;
          this.updateStatsHud();
        }
        this.removeProjectileAt(i);
      }
    }
  }

  private updateSlingshotAndAim(dt: number): void {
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
      this.slingshot.updateTrajectory(
        true,
        pouchPos,
        launchVelocity,
        GRAVITY_Y,
        this.chargeFraction,
        this.targets.getPreviewColliders()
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
    this.waveEl.textContent = String(this.wave);
    this.targetsEl.textContent = `${this.targets.getRemainingCount()} / ${this.targets.getTotalCount()}`;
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

  public startNewGame(): void {
    if (this.waveAdvanceTimer !== null) {
      window.clearTimeout(this.waveAdvanceTimer);
      this.waveAdvanceTimer = null;
    }

    this.cancelAim();
    this.isRebounding = false;
    this.clearProjectiles();
    this.particles.clear();

    this.score = 0;
    this.wave = 1;
    this.streak = 0;
    this.reloadTimer = 0;
    this.slingshot.setAmmoLoaded(true);
    this.slingshot.updatePouchVisual(this.slingshot.restPouchPos, 0, false);

    this.targets.spawnWave(this.wave);
    this.updateStatsHud();
    this.updateChargeHud();
    this.showBanner('Wave 1 — Aim & Hold to Draw', 1500);
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      requestAnimationFrame(tick);
      const frameDt = Math.min(0.05, (now - this.lastTimestamp) / 1000);
      this.lastTimestamp = now;

      this.updateSlingshotAndAim(frameDt);

      this.physicsAccumulator += frameDt;
      while (this.physicsAccumulator >= this.fixedDt) {
        this.stepPhysics(this.fixedDt);
        this.physicsAccumulator -= this.fixedDt;
      }

      this.particles.update(frameDt);
      this.renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(tick);
  }
}
