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

export class ShatterParticleSystem {
  private readonly group = new THREE.Group();
  private readonly shards: ShardParticle[] = [];
  private readonly rings: ShockwaveRing[] = [];
  private readonly shardGeometries: THREE.BufferGeometry[];
  private readonly ringGeometry: THREE.RingGeometry;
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
    scene.add(this.group);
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
  }
}
