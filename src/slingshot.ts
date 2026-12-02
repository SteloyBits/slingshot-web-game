import * as THREE from 'three';
import { createWoodTexture } from './textures';

export interface TargetPreviewCollider {
  position: THREE.Vector3;
  radius: number;
  halfThickness: number;
}

export class SlingshotRig {
  public readonly root = new THREE.Group();
  public readonly anchorCenter = new THREE.Vector3(0, 2.45, 0);
  public readonly leftTip = new THREE.Vector3(-0.62, 2.45, 0);
  public readonly rightTip = new THREE.Vector3(0.62, 2.45, 0);
  public readonly restPouchPos = new THREE.Vector3(0, 2.26, 0.18);

  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly leatherMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private readonly leftBand: THREE.Mesh;
  private readonly rightBand: THREE.Mesh;
  private readonly leftBandMat: THREE.MeshStandardMaterial;
  private readonly rightBandMat: THREE.MeshStandardMaterial;
  private readonly pouchGroup = new THREE.Group();
  private readonly loadedBall: THREE.Mesh;
  private readonly standardBallMat: THREE.MeshStandardMaterial;
  private readonly bossBallMat: THREE.MeshStandardMaterial;

  private readonly trajectoryGroup = new THREE.Group();
  private readonly trajectoryDots: THREE.Mesh[] = [];
  private readonly impactMarker: THREE.Mesh;
  private readonly dotCount = 36;

  // Previous-shot ghost arc for instant cerebellar recalibration
  private readonly ghostGroup = new THREE.Group();
  private readonly ghostDots: THREE.Mesh[] = [];
  private readonly ghostEndRing: THREE.Mesh;
  private readonly ghostDotCount = 32;
  private hasGhostArc = false;

  private readonly pouchPos = new THREE.Vector3().copy(this.restPouchPos);
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    const woodTex = createWoodTexture();
    this.woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.72,
      metalness: 0.06,
    });
    this.leatherMat = new THREE.MeshStandardMaterial({
      color: 0x3b2314,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a34a,
      roughness: 0.3,
      metalness: 0.82,
    });
    const woodMat = this.woodMat;
    const leatherMat = this.leatherMat;
    const brassMat = this.brassMat;
    const baseStoneMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
      metalness: 0.15,
    });

    // Stationary pedestal base anchored to the ground
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.44, 0.24, 24), baseStoneMat);
    pedestal.position.set(0, 0.12, 0);
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    this.root.add(pedestal);

    // Main handle stem
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.13, 1.28, 20), woodMat);
    stem.position.set(0, 0.78, 0);
    stem.castShadow = true;
    stem.receiveShadow = true;
    this.root.add(stem);

    // Leather grip wrap around the handle
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.124, 0.62, 20), leatherMat);
    grip.position.set(0, 0.74, 0);
    grip.castShadow = true;
    this.root.add(grip);

    // Left and right sculpted Y-fork branches
    const leftCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.32, 0),
      new THREE.Vector3(-0.24, 1.62, 0),
      new THREE.Vector3(-0.56, 2.04, 0),
      new THREE.Vector3(-0.62, 2.48, 0),
    ]);
    const rightCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.32, 0),
      new THREE.Vector3(0.24, 1.62, 0),
      new THREE.Vector3(0.56, 2.04, 0),
      new THREE.Vector3(0.62, 2.48, 0),
    ]);

    const leftBranch = new THREE.Mesh(new THREE.TubeGeometry(leftCurve, 24, 0.082, 14, false), woodMat);
    const rightBranch = new THREE.Mesh(new THREE.TubeGeometry(rightCurve, 24, 0.082, 14, false), woodMat);
    leftBranch.castShadow = true;
    rightBranch.castShadow = true;
    this.root.add(leftBranch, rightBranch);

    // Rounded fork caps + brass tie-off collars
    const capGeo = new THREE.SphereGeometry(0.084, 14, 14);
    const collarGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.12, 16);

    for (const tip of [this.leftTip, this.rightTip]) {
      const cap = new THREE.Mesh(capGeo, woodMat);
      cap.position.set(tip.x, tip.y + 0.03, tip.z);
      const collar = new THREE.Mesh(collarGeo, brassMat);
      collar.position.set(tip.x, tip.y - 0.03, tip.z);
      collar.castShadow = true;
      this.root.add(cap, collar);
    }

    // Dynamic elastic rubber bands (unit height cylinders scaled & oriented per frame)
    const bandGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 12);
    this.leftBandMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      roughness: 0.42,
      metalness: 0.05,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.15,
    });
    this.rightBandMat = this.leftBandMat.clone();

    this.leftBand = new THREE.Mesh(bandGeo, this.leftBandMat);
    this.rightBand = new THREE.Mesh(bandGeo, this.rightBandMat);
    this.leftBand.castShadow = true;
    this.rightBand.castShadow = true;
    this.root.add(this.leftBand, this.rightBand);

    // Leather pouch cup + loaded steel/stone sphere
    const pouchCup = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.09), leatherMat);
    pouchCup.position.set(0, 0, 0.13);
    pouchCup.castShadow = true;
    this.pouchGroup.add(pouchCup);

    const ballGeo = new THREE.SphereGeometry(0.18, 22, 22);
    this.standardBallMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.26,
      metalness: 0.72,
    });
    this.bossBallMat = new THREE.MeshStandardMaterial({
      color: 0x1f2937,
      roughness: 0.32,
      metalness: 0.9,
    });
    this.loadedBall = new THREE.Mesh(ballGeo, this.standardBallMat);
    this.loadedBall.castShadow = true;
    this.pouchGroup.add(this.loadedBall);
    this.root.add(this.pouchGroup);

    // Dotted trajectory preview
    const dotGeo = new THREE.SphereGeometry(1, 12, 12);
    for (let i = 0; i < this.dotCount; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.visible = false;
      this.trajectoryGroup.add(dot);
      this.trajectoryDots.push(dot);
    }

    // Highlight ring where the dotted trajectory intersects a target or ground
    const impactGeo = new THREE.RingGeometry(0.22, 0.34, 24);
    const impactMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.impactMarker = new THREE.Mesh(impactGeo, impactMat);
    this.impactMarker.visible = false;
    this.trajectoryGroup.add(this.impactMarker);

    this.trajectoryGroup.visible = false;

    // Ghost arc pool showing the player's last shot path while aiming the next shot
    for (let i = 0; i < this.ghostDotCount; i++) {
      const ghostMat = new THREE.MeshBasicMaterial({
        color: 0xc4b5fd,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
      const gDot = new THREE.Mesh(dotGeo, ghostMat);
      gDot.visible = false;
      this.ghostGroup.add(gDot);
      this.ghostDots.push(gDot);
    }
    const ghostEndMat = new THREE.MeshBasicMaterial({
      color: 0xc4b5fd,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.ghostEndRing = new THREE.Mesh(impactGeo, ghostEndMat);
    this.ghostEndRing.visible = false;
    this.ghostGroup.add(this.ghostEndRing);
    this.ghostGroup.visible = false;

    scene.add(this.root);
    scene.add(this.trajectoryGroup);
    scene.add(this.ghostGroup);

    this.updatePouchVisual(this.restPouchPos, 0, true);
  }

  public setAmmoLoaded(loaded: boolean): void {
    this.loadedBall.visible = loaded;
  }

  public setBossAmmo(isBoss: boolean): void {
    this.loadedBall.material = isBoss ? this.bossBallMat : this.standardBallMat;
    this.loadedBall.scale.setScalar(isBoss ? 0.24 / 0.18 : 1);
  }

  /** Cosmetic slingshot finish unlocked purely through earned Skill Rank stars. */
  public applyRankTheme(rankTitle: string): void {
    switch (rankTitle) {
      case 'Marksman':
        // Brass-Inlaid Walnut
        this.woodMat.color.setHex(0x8a5634);
        this.woodMat.roughness = 0.58;
        this.woodMat.metalness = 0.1;
        this.woodMat.emissive.setHex(0x000000);
        this.woodMat.emissiveIntensity = 0;
        this.leatherMat.color.setHex(0x451a03);
        this.brassMat.color.setHex(0xf59e0b);
        break;
      case 'Sharpshooter':
        // Obsidian Carbon Fork
        this.woodMat.color.setHex(0x273449);
        this.woodMat.roughness = 0.36;
        this.woodMat.metalness = 0.58;
        this.woodMat.emissive.setHex(0x0ea5e9);
        this.woodMat.emissiveIntensity = 0.08;
        this.leatherMat.color.setHex(0x0f172a);
        this.brassMat.color.setHex(0xe2e8f0);
        break;
      case 'Deadeye':
        // Gilded Ivory Fork
        this.woodMat.color.setHex(0xf1e8d6);
        this.woodMat.roughness = 0.32;
        this.woodMat.metalness = 0.22;
        this.woodMat.emissive.setHex(0xb45309);
        this.woodMat.emissiveIntensity = 0.06;
        this.leatherMat.color.setHex(0x7f1d1d);
        this.brassMat.color.setHex(0xfacc15);
        break;
      case 'Grandmaster':
        // Celestial Jade Fork
        this.woodMat.color.setHex(0x10b981);
        this.woodMat.roughness = 0.26;
        this.woodMat.metalness = 0.38;
        this.woodMat.emissive.setHex(0x047857);
        this.woodMat.emissiveIntensity = 0.28;
        this.leatherMat.color.setHex(0x1e1b4b);
        this.brassMat.color.setHex(0xfde047);
        break;
      default:
        // Novice — Natural Ashwood Fork
        this.woodMat.color.setHex(0xffffff);
        this.woodMat.roughness = 0.72;
        this.woodMat.metalness = 0.06;
        this.woodMat.emissive.setHex(0x000000);
        this.woodMat.emissiveIntensity = 0;
        this.leatherMat.color.setHex(0x3b2314);
        this.brassMat.color.setHex(0xd4a34a);
        break;
    }
  }

  public setGhostArc(points: THREE.Vector3[]): void {
    const count = Math.min(points.length, this.ghostDotCount);
    this.hasGhostArc = count >= 2;

    for (let i = 0; i < this.ghostDotCount; i++) {
      const dot = this.ghostDots[i];
      if (i < count) {
        dot.visible = true;
        dot.position.copy(points[i]);
        const frac = i / Math.max(1, count - 1);
        dot.scale.setScalar(THREE.MathUtils.lerp(0.085, 0.048, frac));
        const mat = dot.material as THREE.MeshBasicMaterial;
        mat.opacity = THREE.MathUtils.lerp(0.32, 0.14, frac);
      } else {
        dot.visible = false;
      }
    }

    if (this.hasGhostArc) {
      this.ghostEndRing.visible = true;
      this.ghostEndRing.position.copy(points[count - 1]);
      this.ghostEndRing.scale.setScalar(0.85);
    } else {
      this.ghostEndRing.visible = false;
    }
  }

  public setGhostArcVisible(visible: boolean): void {
    this.ghostGroup.visible = visible && this.hasGhostArc;
  }

  public clearGhostArc(): void {
    this.hasGhostArc = false;
    this.ghostGroup.visible = false;
    this.ghostEndRing.visible = false;
    for (const dot of this.ghostDots) {
      dot.visible = false;
    }
  }

  public getPouchPosition(): THREE.Vector3 {
    return this.pouchPos.clone();
  }

  public updatePouchVisual(
    position: THREE.Vector3,
    chargeFraction: number,
    isAiming: boolean
  ): void {
    this.pouchPos.copy(position);
    this.pouchGroup.position.copy(position);

    // Orient local -Z toward the fork anchor so the leather cup stays behind the ball and bands never cross
    if (isAiming) {
      const awayFromAnchor = position.clone().multiplyScalar(2).sub(this.anchorCenter);
      this.pouchGroup.lookAt(awayFromAnchor);
    } else {
      this.pouchGroup.rotation.set(0, 0, 0);
    }

    // Stretch thickness tapers slightly under higher Z tension
    const thickness = THREE.MathUtils.lerp(1.05, 0.64, chargeFraction);

    // Color warms smoothly crimson -> red -> orange-red as draw tension builds
    const bandHue = THREE.MathUtils.lerp(0.96, 1.04, chargeFraction) % 1;
    const bandColor = new THREE.Color().setHSL(
      bandHue,
      0.84,
      THREE.MathUtils.lerp(0.46, 0.56, chargeFraction)
    );
    this.leftBandMat.color.copy(bandColor);
    this.rightBandMat.color.copy(bandColor);
    this.leftBandMat.emissiveIntensity = 0.12 + chargeFraction * 0.45;
    this.rightBandMat.emissiveIntensity = 0.12 + chargeFraction * 0.45;

    const leftAttach = new THREE.Vector3(-0.1, 0, 0.1)
      .applyQuaternion(this.pouchGroup.quaternion)
      .add(position);
    const rightAttach = new THREE.Vector3(0.1, 0, 0.1)
      .applyQuaternion(this.pouchGroup.quaternion)
      .add(position);

    this.positionBand(this.leftBand, this.leftTip, leftAttach, thickness);
    this.positionBand(this.rightBand, this.rightTip, rightAttach, thickness);
  }

  private positionBand(
    band: THREE.Mesh,
    start: THREE.Vector3,
    end: THREE.Vector3,
    thickness: number
  ): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = Math.max(0.001, dir.length());
    band.position.copy(start).addScaledVector(dir, 0.5);
    band.scale.set(thickness, len, thickness);
    band.quaternion.setFromUnitVectors(this.upVec, dir.normalize());
  }

  public updateTrajectory(
    visible: boolean,
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    gravityY: number,
    chargeFraction: number,
    targets: TargetPreviewCollider[],
    projectileRadius = 0.18,
    customSegmentHit?: (a: THREE.Vector3, b: THREE.Vector3, radius: number) => THREE.Vector3 | null,
    guideFraction = 1.0,
    showImpactMarker = true
  ): void {
    this.trajectoryGroup.visible = visible;
    this.impactMarker.visible = false;
    if (!visible) return;

    const clampedFraction = THREE.MathUtils.clamp(guideFraction, 0.12, 1.0);
    const activeDotCount = Math.max(4, Math.round(this.dotCount * clampedFraction));

    const lowColor = new THREE.Color(0x7dd3fc);
    const midColor = new THREE.Color(0xfbbf24);
    const highColor = new THREE.Color(0xf97316);
    const baseColor =
      chargeFraction < 0.5
        ? lowColor.clone().lerp(midColor, chargeFraction * 2)
        : midColor.clone().lerp(highColor, (chargeFraction - 0.5) * 2);

    const stepDt = 0.044;
    const prevPoint = origin.clone();
    const currPoint = new THREE.Vector3();
    let blocked = false;

    for (let i = 0; i < this.dotCount; i++) {
      const dot = this.trajectoryDots[i];
      if (blocked || i >= activeDotCount) {
        dot.visible = false;
        continue;
      }

      const t = (i + 1) * stepDt;
      currPoint.set(
        origin.x + velocity.x * t,
        origin.y + velocity.y * t + 0.5 * gravityY * t * t,
        origin.z + velocity.z * t
      );

      // Check if segment hits any active circular disk target or boss tower block
      const hitTarget =
        this.findSegmentTargetHit(prevPoint, currPoint, targets, projectileRadius) ??
        (customSegmentHit ? customSegmentHit(prevPoint, currPoint, projectileRadius) : null);
      if (hitTarget) {
        dot.visible = false;
        if (showImpactMarker) {
          this.impactMarker.visible = true;
          this.impactMarker.position.copy(hitTarget);
          this.impactMarker.position.z += 0.16;
          this.impactMarker.rotation.set(0, 0, 0);
          const markerMat = this.impactMarker.material as THREE.MeshBasicMaterial;
          markerMat.color.setHex(0xfef08a);
        }
        blocked = true;
        continue;
      }

      // Stop if trajectory hits the ground (ball center reaches projectileRadius)
      if (currPoint.y <= projectileRadius) {
        const denom = prevPoint.y - currPoint.y;
        const alpha = denom > 0.0001 ? (prevPoint.y - projectileRadius) / denom : 0;
        const groundHit = prevPoint.clone().lerp(currPoint, THREE.MathUtils.clamp(alpha, 0, 1));
        if (showImpactMarker) {
          this.impactMarker.visible = true;
          this.impactMarker.position.set(groundHit.x, 0.08, groundHit.z);
          this.impactMarker.rotation.set(-Math.PI / 2, 0, 0);
          const markerMat = this.impactMarker.material as THREE.MeshBasicMaterial;
          markerMat.color.copy(baseColor);
        }
        dot.visible = false;
        blocked = true;
        continue;
      }

      dot.visible = true;
      dot.position.copy(currPoint);

      const progress = i / Math.max(1, activeDotCount - 1);
      const radius = THREE.MathUtils.lerp(0.115, 0.052, progress);
      dot.scale.setScalar(radius);

      const mat = dot.material as THREE.MeshBasicMaterial;
      mat.color.copy(baseColor);
      // Taper opacity smoothly to a whisper at the stub tip when weaned below 100%
      const tailOpacity = clampedFraction < 0.99 ? 0.08 : 0.25;
      mat.opacity = THREE.MathUtils.lerp(0.95, tailOpacity, progress);

      prevPoint.copy(currPoint);
    }
  }

  private findSegmentTargetHit(
    a: THREE.Vector3,
    b: THREE.Vector3,
    targets: TargetPreviewCollider[],
    projectileRadius: number
  ): THREE.Vector3 | null {
    const dz = b.z - a.z;
    if (Math.abs(dz) < 0.0001) return null;

    let closestAlpha = Infinity;
    let closestPoint: THREE.Vector3 | null = null;

    for (const target of targets) {
      const targetZ = target.position.z;
      const minZ = Math.min(a.z, b.z) - (target.halfThickness + projectileRadius);
      const maxZ = Math.max(a.z, b.z) + (target.halfThickness + projectileRadius);
      if (targetZ < minZ || targetZ > maxZ) continue;

      const alpha = THREE.MathUtils.clamp((targetZ - a.z) / dz, 0, 1);
      if (alpha >= closestAlpha) continue;

      const hitX = a.x + (b.x - a.x) * alpha;
      const hitY = a.y + (b.y - a.y) * alpha;
      const dx = hitX - target.position.x;
      const dy = hitY - target.position.y;
      const hitRadius = target.radius + projectileRadius;

      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        closestAlpha = alpha;
        closestPoint = new THREE.Vector3(hitX, hitY, targetZ);
      }
    }

    return closestPoint;
  }
}
