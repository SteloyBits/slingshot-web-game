import * as THREE from 'three';

interface ShardParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  age: number;
  lifetime: number;
  initialScale: THREE.Vector3;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  age: number;
  lifetime: number;
  maxScale: number;
}

interface TrailPuff {
  mesh: THREE.Mesh;
  age: number;
  lifetime: number;
  initialRadius: number;
}

interface WindStreak {
  mesh: THREE.Mesh;
  speedMult: number;
}

export class ShatterParticleSystem {
  private readonly group = new THREE.Group();
  private readonly shards: ShardParticle[] = [];
  private readonly rings: ShockwaveRing[] = [];
  private readonly trailPuffs: TrailPuff[] = [];
  private readonly windStreaks: WindStreak[] = [];
  private readonly shardGeometries: THREE.BufferGeometry[];
  private readonly ringGeometry: THREE.RingGeometry;
  private readonly trailGeometry: THREE.SphereGeometry;
  private readonly windStreakGeo: THREE.BoxGeometry;
  private readonly windStreakMat: THREE.MeshBasicMaterial;
  private readonly gravity = -16.5;

  constructor(scene: THREE.Scene) {
    // Varied jagged/angular shard shapes resembling broken ceramic/clay disk chunks
    this.shardGeometries = [
      new THREE.TetrahedronGeometry(0.18, 0),
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.BoxGeometry(0.24, 0.14, 0.08),
      new THREE.CylinderGeometry(0.05, 0.16, 0.07, 5),
    ];
    this.ringGeometry = new THREE.RingGeometry(0.75, 1.0, 32);
    this.trailGeometry = new THREE.SphereGeometry(1, 8, 8);
    this.windStreakGeo = new THREE.BoxGeometry(1.1, 0.035, 0.035);
    this.windStreakMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    // Ambient diegetic wind streaks across the range corridor
    for (let i = 0; i < 24; i++) {
      const streak = new THREE.Mesh(this.windStreakGeo, this.windStreakMat);
      streak.position.set(
        (Math.random() - 0.5) * 26,
        1.5 + Math.random() * 9.5,
        -10 - Math.random() * 34
      );
      streak.visible = false;
      this.group.add(streak);
      this.windStreaks.push({
        mesh: streak,
        speedMult: 0.75 + Math.random() * 0.65,
      });
    }

    scene.add(this.group);
  }

  public updateWindStreaks(dt: number, windX: number, windZ: number): void {
    const mag = Math.hypot(windX, windZ);
    const active = mag > 0.35;
    if (!active) {
      for (const s of this.windStreaks) s.mesh.visible = false;
      return;
    }

    const yaw = Math.atan2(-windZ, windX);
    const lenScale = THREE.MathUtils.clamp(0.7 + mag * 0.32, 0.7, 2.4);
    this.windStreakMat.opacity = THREE.MathUtils.clamp((mag - 0.35) * 0.11, 0.08, 0.34);

    for (const s of this.windStreaks) {
      s.mesh.visible = true;
      s.mesh.rotation.y = yaw;
      s.mesh.scale.set(lenScale, 1, 1);
      s.mesh.position.x += windX * 2.8 * s.speedMult * dt;
      s.mesh.position.z += windZ * 2.8 * s.speedMult * dt;

      if (s.mesh.position.x > 14) s.mesh.position.x = -14;
      if (s.mesh.position.x < -14) s.mesh.position.x = 14;
      if (s.mesh.position.z > -6) s.mesh.position.z = -46;
      if (s.mesh.position.z < -46) s.mesh.position.z = -6;
    }
  }

  public spawnShockwave(center: THREE.Vector3, maxScale: number, colorHex: number): void {
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeometry, ringMat);
    ringMesh.position.copy(center);
    ringMesh.scale.setScalar(0.5);
    this.group.add(ringMesh);
    this.rings.push({
      mesh: ringMesh,
      age: 0,
      lifetime: 0.45,
      maxScale,
    });
  }

  public spawnArmorCrack(center: THREE.Vector3, radius: number): void {
    const colors = [0x94a3b8, 0x475569, 0xfef08a, 0xf97316];
    for (let i = 0; i < 26; i++) {
      const geo = this.shardGeometries[i % this.shardGeometries.length];
      const col = colors[i % colors.length];
      const mat = new THREE.MeshStandardMaterial({
        color: col,
        roughness: 0.3,
        metalness: 0.78,
        emissive: i % 3 === 0 ? 0xf59e0b : 0x000000,
        emissiveIntensity: i % 3 === 0 ? 0.65 : 0,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const angle = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
      mesh.position.set(
        center.x + Math.cos(angle) * radius * 0.85,
        center.y + Math.sin(angle) * radius * 0.85,
        center.z + 0.14
      );
      const s = 0.45 + Math.random() * 0.45;
      const initialScale = new THREE.Vector3(s, s, s * 0.6);
      mesh.scale.copy(initialScale);

      const speed = 4.5 + Math.random() * 6.5;
      this.group.add(mesh);
      this.shards.push({
        mesh,
        velocity: new THREE.Vector3(
          Math.cos(angle) * speed,
          Math.sin(angle) * speed + 2.4,
          1.5 + Math.random() * 2.5
        ),
        angularVelocity: new THREE.Vector3(
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18,
          (Math.random() - 0.5) * 18
        ),
        age: 0,
        lifetime: 0.75 + Math.random() * 0.45,
        initialScale,
      });
    }
    this.spawnShockwave(center, radius * 1.9, 0x94a3b8);
  }

  public spawnTrailPuff(position: THREE.Vector3, isBoss: boolean): void {
    const mat = new THREE.MeshBasicMaterial({
      color: isBoss ? 0xfbbf24 : 0xe0f2fe,
      transparent: true,
      opacity: isBoss ? 0.55 : 0.45,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.trailGeometry, mat);
    mesh.position.copy(position);
    const initialRadius = isBoss ? 0.11 : 0.075;
    mesh.scale.setScalar(initialRadius);
    this.group.add(mesh);
    this.trailPuffs.push({
      mesh,
      age: 0,
      lifetime: 0.34,
      initialRadius,
    });
  }

  public spawnRimGraze(
    point: THREE.Vector3,
    rimNormal: THREE.Vector3,
    isRazorClose: boolean
  ): void {
    const count = isRazorClose ? 18 : 11;
    const sparkGeo = this.shardGeometries[0];
    for (let i = 0; i < count; i++) {
      const color = i % 2 === 0 ? 0x7dd3fc : 0xfef08a;
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.2,
        metalness: 0.3,
        emissive: color,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.position.copy(point);
      const s = 0.24 + Math.random() * 0.28;
      const initialScale = new THREE.Vector3(s, s, s);
      mesh.scale.copy(initialScale);

      const speed = (isRazorClose ? 5.5 : 3.8) + Math.random() * 5.0;
      const velocity = rimNormal
        .clone()
        .multiplyScalar(speed)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 3.2,
            1.4 + Math.random() * 2.8,
            -2.0 - Math.random() * 2.5
          )
        );
      const angularVelocity = new THREE.Vector3(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16
      );

      this.group.add(mesh);
      this.shards.push({
        mesh,
        velocity,
        angularVelocity,
        age: 0,
        lifetime: 0.36 + Math.random() * 0.24,
        initialScale,
      });
    }
  }

  public spawnDiskShatter(
    center: THREE.Vector3,
    radius: number,
    impactPoint: THREE.Vector3,
    impactVelocity: THREE.Vector3,
    colors: number[],
    isBullseye: boolean
  ): void {
    const shardCount = isBullseye ? 58 : 44;
    const forwardImpulse = impactVelocity.clone().multiplyScalar(0.22);
    if (forwardImpulse.length() > 12) {
      forwardImpulse.setLength(12);
    }

    for (let i = 0; i < shardCount; i++) {
      const geo = this.shardGeometries[i % this.shardGeometries.length];
      const color = colors[i % colors.length];
      const isSpark = i >= shardCount - 12;

      const mat = new THREE.MeshStandardMaterial({
        color: isSpark ? 0xfef08a : color,
        roughness: isSpark ? 0.2 : 0.45,
        metalness: isSpark ? 0.35 : 0.08,
        emissive: isSpark ? 0xf59e0b : color,
        emissiveIntensity: isSpark ? 0.85 : 0.12,
        transparent: true,
        opacity: 1,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = !isSpark;

      // Distribute starting positions across the circular disk face
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * radius * 0.96;
      const offsetX = Math.cos(angle) * dist;
      const offsetY = Math.sin(angle) * dist;
      const offsetZ = (Math.random() - 0.5) * 0.16;

      mesh.position.set(center.x + offsetX, center.y + offsetY, center.z + offsetZ);
      mesh.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2
      );

      const sizeMult = isSpark
        ? 0.35 + Math.random() * 0.35
        : (0.55 + Math.random() * 0.9) * Math.max(0.75, radius * 0.72);
      const initialScale = new THREE.Vector3(
        sizeMult * (0.7 + Math.random() * 0.6),
        sizeMult * (0.7 + Math.random() * 0.6),
        sizeMult * (0.45 + Math.random() * 0.5)
      );
      mesh.scale.copy(initialScale);

      // Radial burst away from impact point + projectile carry-through
      const radial = mesh.position.clone().sub(impactPoint);
      if (radial.lengthSq() < 0.001) {
        radial.set(Math.cos(angle), Math.sin(angle), 0.2);
      }
      radial.normalize();

      const burstSpeed = (isSpark ? 7.5 : 4.2) + Math.random() * (isBullseye ? 9.5 : 7.0);
      const velocity = radial
        .multiplyScalar(burstSpeed)
        .add(forwardImpulse)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 2.2 + Math.random() * 3.8, (Math.random() - 0.5) * 3.0));

      const angularVelocity = new THREE.Vector3(
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 18
      );

      const lifetime = (isSpark ? 0.65 : 1.35) + Math.random() * 0.75;

      this.group.add(mesh);
      this.shards.push({
        mesh,
        velocity,
        angularVelocity,
        age: 0,
        lifetime,
        initialScale,
      });
    }

    // Expanding luminous shockwave ring facing the player
    const ringMat = new THREE.MeshBasicMaterial({
      color: isBullseye ? 0xfef08a : 0xffffff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.ringGeometry, ringMat);
    ringMesh.position.copy(center);
    ringMesh.scale.setScalar(radius * 0.55);
    this.group.add(ringMesh);
    this.rings.push({
      mesh: ringMesh,
      age: 0,
      lifetime: 0.34,
      maxScale: radius * (isBullseye ? 2.4 : 1.9),
    });
  }

  public update(dt: number): void {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const shard = this.shards[i];
      shard.age += dt;
      if (shard.age >= shard.lifetime) {
        this.group.remove(shard.mesh);
        (shard.mesh.material as THREE.Material).dispose();
        this.shards.splice(i, 1);
        continue;
      }

      shard.velocity.y += this.gravity * dt;
      shard.mesh.position.addScaledVector(shard.velocity, dt);

      // Bounce off range ground
      if (shard.mesh.position.y < 0.08) {
        shard.mesh.position.y = 0.08;
        shard.velocity.y = Math.abs(shard.velocity.y) * 0.42;
        shard.velocity.x *= 0.76;
        shard.velocity.z *= 0.76;
        shard.angularVelocity.multiplyScalar(0.8);
      }

      shard.mesh.rotation.x += shard.angularVelocity.x * dt;
      shard.mesh.rotation.y += shard.angularVelocity.y * dt;
      shard.mesh.rotation.z += shard.angularVelocity.z * dt;

      const t = shard.age / shard.lifetime;
      const fade = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
      const mat = shard.mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.max(0, fade);
      shard.mesh.scale.copy(shard.initialScale).multiplyScalar(Math.max(0.05, 1 - t * 0.45));
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const ring = this.rings[i];
      ring.age += dt;
      if (ring.age >= ring.lifetime) {
        this.group.remove(ring.mesh);
        (ring.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }

      const t = ring.age / ring.lifetime;
      const easeOut = 1 - Math.pow(1 - t, 3);
      ring.mesh.scale.setScalar(0.6 + easeOut * ring.maxScale);
      const mat = ring.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.85;
    }

    for (let i = this.trailPuffs.length - 1; i >= 0; i--) {
      const puff = this.trailPuffs[i];
      puff.age += dt;
      if (puff.age >= puff.lifetime) {
        this.group.remove(puff.mesh);
        (puff.mesh.material as THREE.Material).dispose();
        this.trailPuffs.splice(i, 1);
        continue;
      }

      const t = puff.age / puff.lifetime;
      const mat = puff.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.45;
      puff.mesh.scale.setScalar(puff.initialRadius * (1 - t * 0.65));
    }
  }

  public clear(): void {
    for (const shard of this.shards) {
      this.group.remove(shard.mesh);
      (shard.mesh.material as THREE.Material).dispose();
    }
    this.shards.length = 0;

    for (const ring of this.rings) {
      this.group.remove(ring.mesh);
      (ring.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;

    for (const puff of this.trailPuffs) {
      this.group.remove(puff.mesh);
      (puff.mesh.material as THREE.Material).dispose();
    }
    this.trailPuffs.length = 0;
  }
}
