import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { createRangeGroundTexture, createWoodTexture } from './textures';

export interface ArenaBackdropHandle {
  group: THREE.Group;
  setWind(windX: number, windZ?: number): void;
  update(dt: number): void;
  dispose(): void;
}

interface CloudInstance {
  group: THREE.Group;
  speed: number;
  baseY: number;
  bobPhase: number;
  bobAmp: number;
  wrapHalfWidth: number;
}

interface PennantInstance {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
  uCoords: Float32Array;
  phase: number;
  speed: number;
  amplitude: number;
  currentYaw: number;
}

interface LanternPulse {
  halo: THREE.Mesh;
  coreMat: THREE.MeshStandardMaterial;
  phase: number;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createYardageLabelTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#3c2818';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d4a35a';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 60px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createTurfNumberTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255, 252, 240, 0.72)';
    ctx.font = 'bold 74px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, canvas.height / 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createStoneTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#6f706b';
    ctx.fillRect(0, 0, size, size);

    const rand = createSeededRandom(4207);
    const rows = 8;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * 32;
      for (let x = -32; x < size + 32; x += 64) {
        const shade = Math.floor(96 + rand() * 32);
        const warm = Math.floor(shade + 4 + rand() * 6);
        const cool = Math.floor(shade - 4);
        ctx.fillStyle = `rgb(${warm}, ${shade}, ${cool})`;
        ctx.fillRect(x + offset + 2, y + 2, 60, rowH - 4);
      }
    }

    // Subtle weathering speckles
    for (let i = 0; i < 900; i++) {
      const sx = rand() * size;
      const sy = rand() * size;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 248, 232, 0.08)' : 'rgba(24, 24, 20, 0.12)';
      ctx.fillRect(sx, sy, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createLanternGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx);
    grad.addColorStop(0, 'rgba(255, 244, 200, 0.95)');
    grad.addColorStop(0.35, 'rgba(255, 190, 88, 0.52)');
    grad.addColorStop(0.7, 'rgba(245, 140, 42, 0.14)');
    grad.addColorStop(1, 'rgba(245, 140, 42, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPennantGeometry(length: number, hoistHeight: number): {
  geometry: THREE.BufferGeometry;
  basePositions: Float32Array;
  uCoords: Float32Array;
} {
  const segX = 10;
  const segY = 2;
  const vertCount = (segX + 1) * (segY + 1);
  const positions = new Float32Array(vertCount * 3);
  const uCoords = new Float32Array(vertCount);
  const uvs = new Float32Array(vertCount * 2);

  let ptr = 0;
  let uvPtr = 0;
  let uPtr = 0;
  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const halfH = hoistHeight * 0.5 * (1 - u * 0.84);
      const y = (v - 0.5) * 2 * halfH;
      const x = u * length;
      positions[ptr++] = x;
      positions[ptr++] = y;
      positions[ptr++] = 0;
      uCoords[uPtr++] = u;
      uvs[uvPtr++] = u;
      uvs[uvPtr++] = v;
    }
  }

  const indices: number[] = [];
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  return {
    geometry,
    basePositions: new Float32Array(positions),
    uCoords,
  };
}

function createDisplacedBoulderGeometry(
  radius: number,
  seed: number
): THREE.BufferGeometry {
  const rand = createSeededRandom(seed);
  const geo = new THREE.DodecahedronGeometry(radius, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  const phaseA = rand() * Math.PI * 2;
  const phaseB = rand() * Math.PI * 2;
  const squashY = 0.68 + rand() * 0.24;

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n =
      1 +
      0.14 * Math.sin(v.x * 2.4 + phaseA) * Math.cos(v.z * 2.1 + phaseB) +
      0.09 * Math.cos(v.y * 3.1 + phaseA);
    v.multiplyScalar(n);
    v.y *= squashY;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createRidgeRingGeometry(options: {
  innerRadius: number;
  outerRadius: number;
  segments: number;
  minHeight: number;
  maxHeight: number;
  baseColor: THREE.Color;
  midColor: THREE.Color;
  peakColor: THREE.Color;
  seed: number;
  angleStart: number;
  angleEnd: number;
  centerZ: number;
}): THREE.BufferGeometry {
  const {
    innerRadius,
    outerRadius,
    segments,
    minHeight,
    maxHeight,
    baseColor,
    midColor,
    peakColor,
    seed,
    angleStart,
    angleEnd,
    centerZ,
  } = options;

  const rand = createSeededRandom(seed);
  const phase1 = rand() * Math.PI * 2;
  const phase2 = rand() * Math.PI * 2;
  const phase3 = rand() * Math.PI * 2;

  const ringSteps = 3; // inner foot -> ridge crest -> outer foot
  const vertCount = (segments + 1) * (ringSteps + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const tempColor = new THREE.Color();

  let pIdx = 0;
  let cIdx = 0;

  for (let ir = 0; ir <= ringSteps; ir++) {
    const rFrac = ir / ringSteps;
    for (let is = 0; is <= segments; is++) {
      const sFrac = is / segments;
      const angle = THREE.MathUtils.lerp(angleStart, angleEnd, sFrac);

      // Multi-octave ridge profile
      const w1 = Math.sin(angle * 4.5 + phase1) * 0.45 + 0.5;
      const w2 = Math.sin(angle * 11.0 + phase2) * 0.3 + 0.5;
      const w3 = Math.cos(angle * 21.0 + phase3) * 0.25 + 0.5;
      const ridgeFactor = THREE.MathUtils.clamp(w1 * 0.52 + w2 * 0.32 + w3 * 0.16, 0, 1);

      // Taper ends smoothly down into the ground
      const edgeFade =
        THREE.MathUtils.smoothstep(sFrac, 0, 0.08) *
        (1 - THREE.MathUtils.smoothstep(sFrac, 0.92, 1.0));

      const crestHeight = THREE.MathUtils.lerp(minHeight, maxHeight, ridgeFactor) * edgeFade;

      // Cross-section profile: 0 -> foot, 1 -> front slope, 2 -> crest, 3 -> back foot
      let y = -1.2;
      let radOffset = 0;
      if (ir === 1) {
        y = crestHeight * 0.55;
        radOffset = (w2 - 0.5) * 4.5;
      } else if (ir === 2) {
        y = crestHeight;
        radOffset = (w3 - 0.5) * 6.0;
      }

      const radius = THREE.MathUtils.lerp(innerRadius, outerRadius, rFrac) + radOffset;
      const x = Math.sin(angle) * radius;
      const z = centerZ - Math.cos(angle) * radius;

      positions[pIdx++] = x;
      positions[pIdx++] = y;
      positions[pIdx++] = z;

      const hNorm = THREE.MathUtils.clamp(y / Math.max(1, maxHeight), 0, 1);
      if (hNorm < 0.62) {
        tempColor.copy(baseColor).lerp(midColor, hNorm / 0.62);
      } else {
        tempColor.copy(midColor).lerp(peakColor, (hNorm - 0.62) / 0.38);
      }
      colors[cIdx++] = tempColor.r;
      colors[cIdx++] = tempColor.g;
      colors[cIdx++] = tempColor.b;
    }
  }

  const indices: number[] = [];
  const stride = segments + 1;
  for (let ir = 0; ir < ringSteps; ir++) {
    for (let is = 0; is < segments; is++) {
      const a = ir * stride + is;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildArenaBackdrop(
  scene: THREE.Scene,
  world: RAPIER.World
): ArenaBackdropHandle {
  const group = new THREE.Group();
  group.name = 'arena-backdrop';

  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  const trackGeo = <T extends THREE.BufferGeometry>(geo: T): T => {
    geometries.add(geo);
    return geo;
  };
  const trackMat = <T extends THREE.Material>(mat: T): T => {
    materials.add(mat);
    return mat;
  };
  const trackTex = <T extends THREE.Texture>(tex: T): T => {
    textures.add(tex);
    return tex;
  };

  const clouds: CloudInstance[] = [];
  const pennants: PennantInstance[] = [];
  const lanternPulses: LanternPulse[] = [];

  // =========================================================================
  // 1. GOLDEN-HOUR SKY, ATMOSPHERE & LIGHTING
  // =========================================================================
  const sunDir = new THREE.Vector3(0.41, 0.33, -0.85).normalize();

  scene.background = new THREE.Color(0xdcc2a4);
  scene.fog = new THREE.FogExp2(0xdcc2a4, 0.0056);

  const skyGeo = trackGeo(new THREE.SphereGeometry(210, 40, 24));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x1b4b8f) },
        uMidSkyColor: { value: new THREE.Color(0x5d9ad4) },
        uHorizonColor: { value: new THREE.Color(0xf4c08b) },
        uGroundColor: { value: new THREE.Color(0xc2a88d) },
        uSunColor: { value: new THREE.Color(0xfff4d4) },
        uSunHaloColor: { value: new THREE.Color(0xffb45c) },
        uSunDir: { value: sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uMidSkyColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uGroundColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunHaloColor;
        uniform vec3 uSunDir;
        varying vec3 vDir;

        void main() {
          vec3 dir = normalize(vDir);
          float h = dir.y;

          vec3 skyCol;
          if (h >= 0.0) {
            float midMix = smoothstep(0.0, 0.34, h);
            float zenithMix = pow(clamp(h, 0.0, 1.0), 0.72);
            skyCol = mix(uHorizonColor, uMidSkyColor, midMix);
            skyCol = mix(skyCol, uZenithColor, zenithMix);
          } else {
            skyCol = mix(uHorizonColor, uGroundColor, smoothstep(0.0, -0.22, h));
          }

          float sunDot = max(dot(dir, uSunDir), 0.0);
          float horizonMask = exp(-max(h, 0.0) * 3.1) * smoothstep(-0.08, 0.05, h);

          // Broad golden-hour atmospheric scatter toward sun azimuth
          skyCol += uSunHaloColor * pow(sunDot, 3.5) * (0.28 + 0.34 * horizonMask);

          // Inner radiant sun halo
          skyCol += uSunHaloColor * pow(sunDot, 26.0) * 0.42;
          skyCol += uSunColor * pow(sunDot, 180.0) * 0.75;

          // Subtle high-altitude golden cirrus wisps
          if (h > 0.05) {
            vec2 skyUv = dir.xz / (h + 0.25);
            float wisp = sin(skyUv.x * 2.1 + skyUv.y * 1.4) * cos(skyUv.x * 0.9 - skyUv.y * 2.3);
            float wispMask = smoothstep(0.45, 0.95, wisp) * smoothstep(0.05, 0.28, h) * (1.0 - smoothstep(0.55, 0.9, h));
            skyCol = mix(skyCol, mix(uHorizonColor, uSunColor, 0.55), wispMask * 0.14);
          }

          // Visible solar disc
          float sunDisc = smoothstep(0.9983, 0.99935, sunDot) * smoothstep(-0.02, 0.03, h);
          skyCol = mix(skyCol, uSunColor * 1.35, sunDisc);

          gl_FragColor = vec4(skyCol, 1.0);
        }
      `,
    })
  );
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  group.add(skyDome);

  // Sky/ground natural ambient bounce
  const hemiLight = new THREE.HemisphereLight(0xd4e8ff, 0x5c4c34, 0.95);
  group.add(hemiLight);

  // Warm golden-hour sun aligned with the sky sun direction
  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(0, 1.0, -20);
  group.add(sunTarget);

  const sunLight = new THREE.DirectionalLight(0xffdfb3, 2.35);
  sunLight.position.copy(sunTarget.position).addScaledVector(sunDir, 50);
  sunLight.target = sunTarget;
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 105;
  sunLight.shadow.camera.left = -30;
  sunLight.shadow.camera.right = 30;
  sunLight.shadow.camera.top = 30;
  sunLight.shadow.camera.bottom = -30;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.02;
  group.add(sunLight);

  // Subtle cool sky rim/fill light (no shadows) so slingshot wood and targets pop
  const fillTarget = new THREE.Object3D();
  fillTarget.position.set(0, 3.0, -24);
  group.add(fillTarget);

  const fillLight = new THREE.DirectionalLight(0xbfe0ff, 1.05);
  fillLight.position.set(-16, 15, 22);
  fillLight.target = fillTarget;
  fillLight.castShadow = false;
  group.add(fillLight);

  // =========================================================================
  // 2. DRIFTING 3D MULTI-PUFF CLOUDS (y >= 24, well clear of y <= 18 corridor)
  // =========================================================================
  const cloudPuffGeo = trackGeo(new THREE.IcosahedronGeometry(1, 2));
  const cloudMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff6ea,
      emissive: 0xe8b584,
      emissiveIntensity: 0.22,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const cloudUndersideMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf2d2b3,
      emissive: 0xd49464,
      emissiveIntensity: 0.16,
      roughness: 0.98,
      metalness: 0.0,
    })
  );

  const cloudRand = createSeededRandom(1019);
  const cloudSpecs: Array<{ x: number; y: number; z: number; scale: number; speed: number }> = [
    { x: -78, y: 31, z: -64, scale: 3.1, speed: 0.65 },
    { x: -34, y: 35, z: -88, scale: 3.8, speed: 0.52 },
    { x: 18, y: 32, z: -78, scale: 3.2, speed: 0.6 },
    { x: 64, y: 36, z: -96, scale: 4.1, speed: 0.48 },
    { x: -96, y: 39, z: -112, scale: 4.4, speed: 0.42 },
    { x: -52, y: 27, z: -54, scale: 2.4, speed: 0.78 },
    { x: -8, y: 40, z: -122, scale: 4.6, speed: 0.38 },
    { x: 46, y: 29, z: -60, scale: 2.7, speed: 0.72 },
    { x: 94, y: 38, z: -116, scale: 4.2, speed: 0.45 },
    { x: -20, y: 28, z: -50, scale: 2.2, speed: 0.82 },
    { x: 82, y: 30, z: -74, scale: 3.0, speed: 0.66 },
    { x: -64, y: 44, z: -132, scale: 5.0, speed: 0.34 },
    { x: 30, y: 43, z: -130, scale: 4.8, speed: 0.36 },
    { x: -108, y: 28, z: -82, scale: 3.3, speed: 0.58 },
  ];

  for (const spec of cloudSpecs) {
    const cloudGroup = new THREE.Group();
    const puffCount = 5 + Math.floor(cloudRand() * 3);
    for (let i = 0; i < puffCount; i++) {
      const frac = puffCount > 1 ? i / (puffCount - 1) - 0.5 : 0;
      const puffMat = i % 3 === 0 ? cloudUndersideMat : cloudMat;
      const puff = new THREE.Mesh(cloudPuffGeo, puffMat);
      const px = frac * 4.4 + (cloudRand() - 0.5) * 0.7;
      const py = (1 - Math.abs(frac) * 1.45) * 0.75 + (cloudRand() - 0.5) * 0.3;
      const pz = (cloudRand() - 0.5) * 1.25;
      const rx = (1.15 - Math.abs(frac) * 0.45) * (0.9 + cloudRand() * 0.3);
      const ry = (0.72 - Math.abs(frac) * 0.25) * (0.85 + cloudRand() * 0.25);
      const rz = (0.95 - Math.abs(frac) * 0.35) * (0.9 + cloudRand() * 0.25);
      puff.position.set(px, py, pz);
      puff.scale.set(rx, ry, rz);
      cloudGroup.add(puff);
    }
    cloudGroup.position.set(spec.x, spec.y, spec.z);
    cloudGroup.scale.setScalar(spec.scale);
    group.add(cloudGroup);

    clouds.push({
      group: cloudGroup,
      speed: spec.speed,
      baseY: spec.y,
      bobPhase: cloudRand() * Math.PI * 2,
      bobAmp: 0.18 + cloudRand() * 0.18,
      wrapHalfWidth: 122,
    });
  }

  // =========================================================================
  // 3. MOWED TURF GROUND, YARDAGE STRIPS & RAPIER COLLIDER
  // =========================================================================
  const groundTex = trackTex(createRangeGroundTexture());
  const groundGeo = trackGeo(new THREE.PlaneGeometry(180, 180));
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: groundTex,
      roughness: 0.93,
      metalness: 0.0,
    })
  );
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, 0, -40);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Subtle distant meadow skirt beyond the 180x180 turf so horizon has no gap
  const skirtGeo = trackGeo(new THREE.CircleGeometry(205, 48));
  const skirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b5835,
      roughness: 0.98,
      metalness: 0.0,
    })
  );
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.rotation.x = -Math.PI / 2;
  skirtMesh.position.set(0, -0.14, -10);
  group.add(skirtMesh);

  // Rapier static ground collider matching exact range spec
  const groundBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, -40)
  );
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(90, 0.5, 90).setRestitution(0.48).setFriction(0.6),
    groundBody
  );

  // Shared materials for stonework & timber across arena structures
  const woodTex = trackTex(createWoodTexture());
  woodTex.repeat.set(1, 2);
  const woodMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0xd9bfa5,
      roughness: 0.84,
      metalness: 0.04,
    })
  );
  const darkTimberMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x8f6b4f,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  const stoneTex = trackTex(createStoneTexture());
  stoneTex.repeat.set(3, 2);
  const stoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: stoneTex,
      color: 0xc9c2b6,
      roughness: 0.92,
      metalness: 0.04,
    })
  );
  const darkStoneMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x565957,
      roughness: 0.92,
      metalness: 0.08,
    })
  );
  const ironMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2a2f36,
      roughness: 0.45,
      metalness: 0.78,
    })
  );
  const roofMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b3a2a,
      roughness: 0.86,
      metalness: 0.06,
    })
  );

  // Flush firing-line stone pad beneath the stationary slingshot at (0, 0, 0)
  const padOuterGeo = trackGeo(new THREE.CylinderGeometry(1.75, 1.9, 0.03, 28));
  const padOuter = new THREE.Mesh(padOuterGeo, stoneMat);
  padOuter.position.set(0, 0.015, 0);
  padOuter.receiveShadow = true;
  group.add(padOuter);

  const padRingGeo = trackGeo(new THREE.RingGeometry(1.42, 1.54, 32));
  const linePaintMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfefdf7,
      transparent: true,
      opacity: 0.56,
    })
  );
  const padRing = new THREE.Mesh(padRingGeo, linePaintMat);
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.set(0, 0.032, 0);
  group.add(padRing);

  // Crisp white yardage marker strips (15m, 25m, 35m, 45m) + side distance markers
  const mainStripGeo = trackGeo(new THREE.PlaneGeometry(25.6, 0.22));
  const borderStripGeo = trackGeo(new THREE.PlaneGeometry(0.18, 52));
  const turfNumGeo = trackGeo(new THREE.PlaneGeometry(2.2, 1.1));
  const stakePostGeo = trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 0.85, 8));
  const stakePlaqueGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.46, 0.08));

  // Crisp subtle lane edge guide stripes at x = ±12.75
  for (const edgeX of [-12.75, 12.75]) {
    const laneEdge = new THREE.Mesh(borderStripGeo, linePaintMat);
    laneEdge.rotation.x = -Math.PI / 2;
    laneEdge.position.set(edgeX, 0.018, -28);
    group.add(laneEdge);
  }

  const yardageDistances = [15, 25, 35, 45];
  for (const meters of yardageDistances) {
    const z = -meters;

    // Crisp horizontal white yardage strip
    const strip = new THREE.Mesh(mainStripGeo, linePaintMat);
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.02, z);
    group.add(strip);

    // Painted turf yardage numeral on both left & right inner shoulders
    const turfNumTex = trackTex(createTurfNumberTexture(`${meters}m`));
    const turfNumMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: turfNumTex,
        transparent: true,
        depthWrite: false,
      })
    );
    for (const side of [-1, 1]) {
      const numMesh = new THREE.Mesh(turfNumGeo, turfNumMat);
      numMesh.rotation.x = -Math.PI / 2;
      numMesh.position.set(side * 11.1, 0.024, z + 0.85);
      group.add(numMesh);
    }

    // Wooden yardage marker stakes safely outside the fence at x = ±14.2
    const plaqueTex = trackTex(createYardageLabelTexture(`${meters}m`));
    const plaqueFaceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: plaqueTex,
        roughness: 0.72,
        metalness: 0.05,
      })
    );
    for (const side of [-1, 1]) {
      const stakeGroup = new THREE.Group();
      const post = new THREE.Mesh(stakePostGeo, darkTimberMat);
      post.position.y = 0.42;
      post.castShadow = true;
      post.receiveShadow = true;

      const plaque = new THREE.Mesh(stakePlaqueGeo, [
        darkTimberMat,
        darkTimberMat,
        darkTimberMat,
        darkTimberMat,
        plaqueFaceMat,
        darkTimberMat,
      ]);
      plaque.position.set(0, 0.78, 0.03);
      plaque.rotation.y = side * -0.22;
      plaque.castShadow = true;
      plaque.receiveShadow = true;

      stakeGroup.add(post, plaque);
      stakeGroup.position.set(side * 14.25, 0, z);
      group.add(stakeGroup);
    }
  }

  // =========================================================================
  // 4. ARENA PERIMETER: WOODEN LANE FENCING (x = ±13.5)
  // =========================================================================
  const fencePostGeo = trackGeo(new THREE.BoxGeometry(0.2, 1.42, 0.2));
  const fenceCapGeo = trackGeo(new THREE.ConeGeometry(0.17, 0.16, 4));
  const fenceCollarGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.22, 0.28));
  const fenceRailGeo = trackGeo(new THREE.BoxGeometry(0.1, 0.12, 4.0));
  const fenceBraceGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.09, 4.18));

  for (const side of [-13.5, 13.5]) {
    let bayIndex = 0;
    for (let z = 0; z >= -56; z -= 4) {
      const post = new THREE.Mesh(fencePostGeo, woodMat);
      post.position.set(side, 0.71, z);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);

      const cap = new THREE.Mesh(fenceCapGeo, darkTimberMat);
      cap.position.set(side, 1.5, z);
      cap.rotation.y = Math.PI / 4;
      cap.castShadow = true;
      group.add(cap);

      const collar = new THREE.Mesh(fenceCollarGeo, darkStoneMat);
      collar.position.set(side, 0.11, z);
      collar.receiveShadow = true;
      group.add(collar);

      if (z > -56) {
        const midZ = z - 2;
        const topRail = new THREE.Mesh(fenceRailGeo, woodMat);
        topRail.position.set(side, 1.14, midZ);
        topRail.castShadow = true;
        topRail.receiveShadow = true;
        group.add(topRail);

        const lowRail = new THREE.Mesh(fenceRailGeo, darkTimberMat);
        lowRail.position.set(side, 0.56, midZ);
        lowRail.castShadow = true;
        lowRail.receiveShadow = true;
        group.add(lowRail);

        // Diagonal cross-brace on alternating bays for architectural craft
        if (bayIndex % 3 === 1) {
          const brace = new THREE.Mesh(fenceBraceGeo, darkTimberMat);
          brace.position.set(side, 0.85, midZ);
          brace.rotation.x = 0.14;
          brace.castShadow = true;
          group.add(brace);
        }
      }
      bayIndex++;
    }
  }

  // =========================================================================
  // 5. DECORATIVE ARENA SIDE TOWERS WITH LANTERNS & FLUTTERING PENNANTS
  // =========================================================================
  const towerPlinthGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.55, 1.75));
  const towerBaseGeo = trackGeo(new THREE.BoxGeometry(1.38, 1.85, 1.38));
  const towerCornerPostGeo = trackGeo(new THREE.BoxGeometry(0.18, 1, 0.18));
  const towerShaftGeo = trackGeo(new THREE.BoxGeometry(1.06, 1, 1.06));
  const towerBeltGeo = trackGeo(new THREE.BoxGeometry(1.32, 0.16, 1.32));
  const towerEaveGeo = trackGeo(new THREE.BoxGeometry(1.88, 0.18, 1.88));
  const towerRoofGeo = trackGeo(new THREE.ConeGeometry(1.48, 1.35, 4));
  const flagpoleGeo = trackGeo(new THREE.CylinderGeometry(0.035, 0.055, 3.1, 8));
  const finialBallGeo = trackGeo(new THREE.SphereGeometry(0.09, 10, 10));

  const bracketArmGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.07, 0.07));
  const lanternCapGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.22, 6));
  const lanternBodyGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 6));
  const lanternHaloGeo = trackGeo(new THREE.PlaneGeometry(1.35, 1.35));

  const lanternGlowTex = trackTex(createLanternGlowTexture());
  const lanternHaloMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: lanternGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );

  const pennantPalette = [0xc92a2e, 0x0f7a9e, 0xd98a1c, 0xb83236];
  const pennantMats = pennantPalette.map((hex) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.62,
        metalness: 0.04,
        side: THREE.DoubleSide,
      })
    )
  );

  const towerSpecs: Array<{ x: number; z: number; shaftH: number; colorIdx: number }> = [
    { x: -15.4, z: -15, shaftH: 2.3, colorIdx: 0 },
    { x: 15.4, z: -15, shaftH: 2.3, colorIdx: 0 },
    { x: -15.5, z: -31, shaftH: 3.1, colorIdx: 1 },
    { x: 15.5, z: -31, shaftH: 3.1, colorIdx: 1 },
    { x: -15.6, z: -47, shaftH: 3.9, colorIdx: 2 },
    { x: 15.6, z: -47, shaftH: 3.9, colorIdx: 2 },
    { x: -17.4, z: -57, shaftH: 4.5, colorIdx: 3 },
    { x: 17.4, z: -57, shaftH: 4.5, colorIdx: 3 },
  ];

  towerSpecs.forEach((spec, idx) => {
    const tower = new THREE.Group();
    tower.position.set(spec.x, 0, spec.z);

    // Stepped stone foundation
    const plinth = new THREE.Mesh(towerPlinthGeo, darkStoneMat);
    plinth.position.y = 0.275;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    tower.add(plinth);

    const stoneBase = new THREE.Mesh(towerBaseGeo, stoneMat);
    stoneBase.position.y = 0.55 + 0.925;
    stoneBase.castShadow = true;
    stoneBase.receiveShadow = true;
    tower.add(stoneBase);

    // Timber-framed upper tower shaft
    const shaftBottom = 2.4;
    const shaft = new THREE.Mesh(towerShaftGeo, woodMat);
    shaft.scale.y = spec.shaftH;
    shaft.position.y = shaftBottom + spec.shaftH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    tower.add(shaft);

    for (const cx of [-0.52, 0.52]) {
      for (const cz of [-0.52, 0.52]) {
        const corner = new THREE.Mesh(towerCornerPostGeo, darkTimberMat);
        corner.scale.y = spec.shaftH + 0.08;
        corner.position.set(cx, shaftBottom + spec.shaftH * 0.5, cz);
        corner.castShadow = true;
        tower.add(corner);
      }
    }

    const belt = new THREE.Mesh(towerBeltGeo, ironMat);
    belt.position.y = shaftBottom;
    tower.add(belt);

    const roofBaseY = shaftBottom + spec.shaftH;
    const eave = new THREE.Mesh(towerEaveGeo, darkTimberMat);
    eave.position.y = roofBaseY + 0.09;
    eave.castShadow = true;
    tower.add(eave);

    const roof = new THREE.Mesh(towerRoofGeo, roofMat);
    roof.position.y = roofBaseY + 0.18 + 0.675;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tower.add(roof);

    // Warm wrought-iron lantern hanging on the lane-facing side (still x >= 14.3, clear of corridor)
    const inwardSign = spec.x < 0 ? 1 : -1;
    const lanternY = roofBaseY - 0.35;
    const bracket = new THREE.Mesh(bracketArmGeo, ironMat);
    bracket.position.set(inwardSign * 0.82, lanternY + 0.28, 0);
    tower.add(bracket);

    const lanternCap = new THREE.Mesh(lanternCapGeo, ironMat);
    lanternCap.position.set(inwardSign * 1.04, lanternY + 0.14, 0);
    tower.add(lanternCap);

    const coreMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffe4a3,
        emissive: 0xffa73b,
        emissiveIntensity: 1.85,
        roughness: 0.25,
        metalness: 0.0,
      })
    );
    const lanternBody = new THREE.Mesh(lanternBodyGeo, coreMat);
    lanternBody.position.set(inwardSign * 1.04, lanternY - 0.1, 0);
    tower.add(lanternBody);

    const halo = new THREE.Mesh(lanternHaloGeo, lanternHaloMat);
    halo.position.set(inwardSign * 1.04, lanternY - 0.1, 0.22);
    tower.add(halo);

    lanternPulses.push({
      halo,
      coreMat,
      phase: idx * 1.15,
    });

    // Flagpole & fluttering range pennant
    const poleBottom = roofBaseY + 1.38;
    const pole = new THREE.Mesh(flagpoleGeo, ironMat);
    pole.position.y = poleBottom + 1.55;
    pole.castShadow = true;
    tower.add(pole);

    const finial = new THREE.Mesh(finialBallGeo, ironMat);
    finial.position.y = poleBottom + 3.12;
    tower.add(finial);

    const pennantData = createPennantGeometry(2.35, 0.78);
    trackGeo(pennantData.geometry);
    const pennantMesh = new THREE.Mesh(pennantData.geometry, pennantMats[spec.colorIdx]);
    pennantMesh.position.set(0, poleBottom + 2.66, 0);
    // Point flags gently downwind (+X / slightly -Z) so they read crisply against the sky
    pennantMesh.rotation.y = 0.22;
    pennantMesh.castShadow = true;
    tower.add(pennantMesh);

    pennants.push({
      mesh: pennantMesh,
      geometry: pennantData.geometry,
      basePositions: pennantData.basePositions,
      uCoords: pennantData.uCoords,
      phase: idx * 0.92,
      speed: 4.1 + (idx % 3) * 0.45,
      amplitude: 0.22 + (idx % 2) * 0.05,
      currentYaw: 0.22,
    });

    group.add(tower);
  });

  // =========================================================================
  // 6. TIERED EARTH-AND-STONE BACKSTOP WALL (z ≈ -58..-66)
  // =========================================================================
  const backstopGroup = new THREE.Group();
  const bermGrassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b693c,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const bermEarthMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b563e,
      roughness: 0.97,
      metalness: 0.0,
    })
  );

  // Tier 1: Dressed stone retaining wall with timber impact rail at z = -58.5
  const lowerWallGeo = trackGeo(new THREE.BoxGeometry(52, 3.2, 2.2));
  const lowerWall = new THREE.Mesh(lowerWallGeo, stoneMat);
  lowerWall.position.set(0, 1.6, -58.6);
  lowerWall.receiveShadow = true;
  backstopGroup.add(lowerWall);

  const copingGeo = trackGeo(new THREE.BoxGeometry(52.6, 0.36, 2.55));
  const coping = new THREE.Mesh(copingGeo, darkStoneMat);
  coping.position.set(0, 3.38, -58.6);
  coping.receiveShadow = true;
  backstopGroup.add(coping);

  // Horizontal heavy timber bumper beams along lower backstop face
  const bumperBeamGeo = trackGeo(new THREE.BoxGeometry(36, 0.32, 0.28));
  for (const by of [1.1, 2.35]) {
    const beam = new THREE.Mesh(bumperBeamGeo, darkTimberMat);
    beam.position.set(0, by, -57.38);
    beam.receiveShadow = true;
    backstopGroup.add(beam);
  }

  // Stone buttress piers reinforcing the lower retaining wall
  const buttressGeo = trackGeo(new THREE.BoxGeometry(1.15, 3.55, 1.4));
  for (let bx = -24; bx <= 24; bx += 8) {
    const buttress = new THREE.Mesh(buttressGeo, darkStoneMat);
    buttress.position.set(bx, 1.77, -57.8);
    buttress.receiveShadow = true;
    backstopGroup.add(buttress);
  }

  // Tier 2: Sloped trapezoidal earthy terrace rising behind the stone wall (z = -62)
  const midTerraceGeo = trackGeo(new THREE.CylinderGeometry(0.74, 1.0, 1, 4, 1));
  midTerraceGeo.rotateY(Math.PI / 4);
  const midEarth = new THREE.Mesh(midTerraceGeo, bermEarthMat);
  midEarth.scale.set(42, 6.0, 6.4);
  midEarth.position.set(0, 3.0, -62.2);
  midEarth.receiveShadow = true;
  backstopGroup.add(midEarth);

  const midRetainerGeo = trackGeo(new THREE.BoxGeometry(44, 1.9, 1.8));
  const midRetainer = new THREE.Mesh(midRetainerGeo, stoneMat);
  midRetainer.position.set(0, 4.35, -60.8);
  midRetainer.receiveShadow = true;
  backstopGroup.add(midRetainer);

  // Tier 3: Grassy upper berm crown (z = -65.5)
  const upperBermGeo = trackGeo(new THREE.BoxGeometry(64, 4.4, 7.2));
  const upperBerm = new THREE.Mesh(upperBermGeo, bermGrassMat);
  upperBerm.position.set(0, 6.2, -65.4);
  upperBerm.receiveShadow = true;
  backstopGroup.add(upperBerm);

  // Rounded grassy crown shoulders softening the silhouette
  const crownRollGeo = trackGeo(new THREE.CylinderGeometry(3.4, 4.4, 62, 12));
  const crownRoll = new THREE.Mesh(crownRollGeo, bermGrassMat);
  crownRoll.rotation.z = Math.PI / 2;
  crownRoll.position.set(0, 7.4, -65.5);
  crownRoll.receiveShadow = true;
  backstopGroup.add(crownRoll);

  // Decorative timber palisade posts along the backstop crest
  const palisadeGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.17, 2.2, 7));
  for (let px = -26; px <= 26; px += 2.6) {
    const stake = new THREE.Mesh(palisadeGeo, darkTimberMat);
    stake.position.set(px, 8.85, -62.5);
    backstopGroup.add(stake);
  }

  // Two high celebratory backstop center banners framing the valley horizon
  const crestPoleGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.075, 4.2, 8));
  for (const [bIdx, bx] of [
    [0, -9.5],
    [1, 9.5],
  ] as const) {
    const cPole = new THREE.Mesh(crestPoleGeo, ironMat);
    cPole.position.set(bx, 10.6, -62.6);
    backstopGroup.add(cPole);

    const pData = createPennantGeometry(2.8, 0.92);
    trackGeo(pData.geometry);
    const cFlag = new THREE.Mesh(pData.geometry, pennantMats[bIdx]);
    cFlag.position.set(bx, 12.15, -62.6);
    cFlag.rotation.y = 0.18;
    backstopGroup.add(cFlag);

    pennants.push({
      mesh: cFlag,
      geometry: pData.geometry,
      basePositions: pData.basePositions,
      uCoords: pData.uCoords,
      phase: 3.1 + bIdx * 1.4,
      speed: 3.7 + bIdx * 0.4,
      amplitude: 0.28,
      currentYaw: 0.18,
    });
  }

  group.add(backstopGroup);

  // =========================================================================
  // 7. LAYERED ROLLING HILLS & STYLIZED MOUNTAIN RIDGES (beyond z = -70)
  // =========================================================================
  const nearHillsGeo = trackGeo(
    createRidgeRingGeometry({
      innerRadius: 72,
      outerRadius: 108,
      segments: 56,
      minHeight: 7,
      maxHeight: 19,
      baseColor: new THREE.Color(0x3a5d36),
      midColor: new THREE.Color(0x527441),
      peakColor: new THREE.Color(0x788e4e),
      seed: 701,
      angleStart: -Math.PI * 0.64,
      angleEnd: Math.PI * 0.64,
      centerZ: -12,
    })
  );
  const hillsMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
      flatShading: true,
    })
  );
  const nearHills = new THREE.Mesh(nearHillsGeo, hillsMat);
  group.add(nearHills);

  const midRidgeGeo = trackGeo(
    createRidgeRingGeometry({
      innerRadius: 102,
      outerRadius: 138,
      segments: 64,
      minHeight: 14,
      maxHeight: 32,
      baseColor: new THREE.Color(0x3d5b54),
      midColor: new THREE.Color(0x55736c),
      peakColor: new THREE.Color(0x8a9a86),
      seed: 1409,
      angleStart: -Math.PI * 0.72,
      angleEnd: Math.PI * 0.72,
      centerZ: -14,
    })
  );
  const midRidge = new THREE.Mesh(midRidgeGeo, hillsMat);
  group.add(midRidge);

  const mountainRangeGeo = trackGeo(
    createRidgeRingGeometry({
      innerRadius: 132,
      outerRadius: 168,
      segments: 72,
      minHeight: 22,
      maxHeight: 49,
      baseColor: new THREE.Color(0x5b6c80),
      midColor: new THREE.Color(0x888f9e),
      peakColor: new THREE.Color(0xf2dcc8),
      seed: 2819,
      angleStart: -Math.PI * 0.82,
      angleEnd: Math.PI * 0.82,
      centerZ: -14,
    })
  );
  const mountainMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    })
  );
  const mountainRange = new THREE.Mesh(mountainRangeGeo, mountainMat);
  group.add(mountainRange);

  // =========================================================================
  // 8. VARIED STYLIZED PINE TREES & MOSSY BOULDERS FLANKING SIDES (|x| >= 16)
  // =========================================================================
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.34, 2.5, 8));
  const coneLowGeo = trackGeo(new THREE.ConeGeometry(1.9, 3.8, 8));
  const coneMidGeo = trackGeo(new THREE.ConeGeometry(1.5, 3.3, 8));
  const coneTopGeo = trackGeo(new THREE.ConeGeometry(1.05, 2.7, 8));

  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x573720,
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  const foliageMats = [
    trackMat(
      new THREE.MeshStandardMaterial({ color: 0x204a2c, roughness: 0.88, flatShading: true })
    ),
    trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2b5d34, roughness: 0.86, flatShading: true })
    ),
    trackMat(
      new THREE.MeshStandardMaterial({ color: 0x376838, roughness: 0.87, flatShading: true })
    ),
  ];

  const propRand = createSeededRandom(5513);

  const addPineTree = (x: number, z: number, scale: number, shadeIdx: number): void => {
    const tree = new THREE.Group();
    const fMat = foliageMats[shadeIdx % foliageMats.length];

    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    trunk.receiveShadow = true;

    const c1 = new THREE.Mesh(coneLowGeo, fMat);
    c1.position.y = 3.5;
    c1.rotation.y = propRand() * Math.PI;
    c1.castShadow = true;
    c1.receiveShadow = true;

    const c2 = new THREE.Mesh(coneMidGeo, fMat);
    c2.position.y = 5.35;
    c2.rotation.y = propRand() * Math.PI;
    c2.castShadow = true;
    c2.receiveShadow = true;

    const c3 = new THREE.Mesh(coneTopGeo, fMat);
    c3.position.y = 6.95;
    c3.rotation.y = propRand() * Math.PI;
    c3.castShadow = true;

    tree.add(trunk, c1, c2, c3);
    tree.position.set(x, 0, z);
    tree.scale.set(
      scale * (0.9 + propRand() * 0.2),
      scale * (0.92 + propRand() * 0.28),
      scale * (0.9 + propRand() * 0.2)
    );
    tree.rotation.z = (propRand() - 0.5) * 0.05;
    group.add(tree);
  };

  // Curated hero flanking pines + lush outer woodland clusters (all trunks |x| >= 17.5)
  const treeSpecs: Array<[number, number, number]> = [
    // Left flank inner line
    [-18.5, -10, 0.95],
    [-21.2, -19, 1.15],
    [-18.2, -25, 1.0],
    [-23.5, -34, 1.3],
    [-18.8, -40, 1.1],
    [-22.0, -50, 1.35],
    [-24.5, -59, 1.45],
    // Left flank outer woodland
    [-28.5, -14, 1.28],
    [-33.0, -24, 1.48],
    [-29.5, -36, 1.35],
    [-36.5, -44, 1.55],
    [-31.5, -55, 1.5],
    [-40.0, -64, 1.65],
    [-44.5, -30, 1.6],
    [-47.0, -52, 1.7],
    // Right flank inner line
    [18.5, -11, 0.98],
    [21.5, -21, 1.18],
    [18.4, -27, 1.02],
    [23.8, -36, 1.32],
    [18.9, -43, 1.12],
    [22.4, -52, 1.38],
    [25.2, -60, 1.48],
    // Right flank outer woodland
    [29.0, -16, 1.3],
    [33.5, -26, 1.5],
    [30.0, -39, 1.38],
    [37.5, -47, 1.58],
    [32.5, -57, 1.52],
    [41.0, -66, 1.68],
    [45.5, -32, 1.62],
    [48.0, -54, 1.72],
    // Backstop shoulder pines (behind z = -67)
    [-28.0, -70, 1.55],
    [-19.5, -72, 1.4],
    [-11.0, -74, 1.35],
    [11.5, -74, 1.38],
    [20.0, -72, 1.42],
    [29.0, -70, 1.58],
  ];

  treeSpecs.forEach(([tx, tz, scale], i) => {
    addPineTree(tx, tz, scale, i);
  });

  // Mossy boulders flanking sides (|x| >= 16.2) and backstop base
  const boulderGeos = [
    trackGeo(createDisplacedBoulderGeometry(1.0, 9101)),
    trackGeo(createDisplacedBoulderGeometry(1.0, 9102)),
    trackGeo(createDisplacedBoulderGeometry(1.0, 9103)),
  ];
  const mossCapGeo = trackGeo(new THREE.SphereGeometry(0.76, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.48));
  const boulderMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: 0x6f7572, roughness: 0.94, flatShading: true })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x7e8077, roughness: 0.92, flatShading: true })),
  ];
  const mossMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x4c6e3b, roughness: 0.95, flatShading: true })
  );

  const boulderSpecs: Array<[number, number, number]> = [
    [-16.8, -8, 0.95],
    [-17.6, -21, 1.35],
    [-19.2, -22.5, 0.85],
    [-16.9, -36, 1.15],
    [-20.5, -46, 1.55],
    [-18.0, -54, 1.25],
    [-26.5, -28, 1.6],
    [16.8, -9, 1.0],
    [17.8, -23, 1.4],
    [19.4, -24.6, 0.82],
    [17.0, -38, 1.2],
    [20.8, -48, 1.5],
    [18.2, -55, 1.3],
    [27.0, -31, 1.65],
    [-14.8, -57.2, 1.2],
    [14.8, -57.2, 1.25],
  ];

  boulderSpecs.forEach(([bx, bz, scale], i) => {
    const rockGroup = new THREE.Group();
    const rock = new THREE.Mesh(boulderGeos[i % boulderGeos.length], boulderMats[i % boulderMats.length]);
    rock.castShadow = true;
    rock.receiveShadow = true;
    rockGroup.add(rock);

    // Moss cap perched on top of larger boulders
    if (i % 2 === 0) {
      const moss = new THREE.Mesh(mossCapGeo, mossMat);
      moss.position.y = 0.28;
      moss.scale.set(1.02, 0.65, 1.02);
      moss.receiveShadow = true;
      rockGroup.add(moss);
    }

    rockGroup.position.set(bx, scale * 0.42, bz);
    rockGroup.rotation.set(0, propRand() * Math.PI * 2, 0);
    rockGroup.scale.set(scale * 1.15, scale * 0.85, scale);
    group.add(rockGroup);
  });

  scene.add(group);

  // =========================================================================
  // 9. ANIMATION, DIEGETIC WIND & CLEAN DISPOSAL
  // =========================================================================
  let elapsed = 0;
  let disposed = false;
  let windX = 0;
  let windZ = 0;

  const setWind = (wx: number, wz = 0): void => {
    windX = wx;
    windZ = wz;
  };

  const update = (dt: number): void => {
    if (disposed) return;
    elapsed += dt;

    const windMag = Math.hypot(windX, windZ);
    const hasWind = windMag > 0.18;
    const targetYaw = hasWind ? Math.atan2(-windZ, windX) : 0.2;
    const flutterSpeedMult = hasWind ? 1.0 + Math.min(2.2, windMag * 0.42) : 0.58;
    const flutterAmpMult = hasWind ? 0.85 + Math.min(1.25, windMag * 0.24) : 0.45;
    const droop = hasWind ? 0 : -0.22;

    // Drift 3D clouds smoothly across the golden-hour sky, biased by live crosswind
    const cloudWindBias = hasWind ? windX * 0.32 : 0;
    for (const cloud of clouds) {
      cloud.group.position.x += (cloud.speed + cloudWindBias) * dt;
      if (cloud.group.position.x > cloud.wrapHalfWidth) {
        cloud.group.position.x = -cloud.wrapHalfWidth;
      } else if (cloud.group.position.x < -cloud.wrapHalfWidth) {
        cloud.group.position.x = cloud.wrapHalfWidth;
      }
      cloud.group.position.y =
        cloud.baseY + Math.sin(elapsed * 0.55 + cloud.bobPhase) * cloud.bobAmp;
    }

    // Ripple fluttering range pennants aligned with live wind direction & strength
    for (const flag of pennants) {
      // Shortest-angle lerp toward wind heading
      let diff = targetYaw - flag.currentYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      flag.currentYaw += diff * Math.min(1, dt * 4.5);
      flag.mesh.rotation.y = flag.currentYaw;

      const posAttr = flag.geometry.attributes.position as THREE.BufferAttribute;
      const base = flag.basePositions;
      const uCoords = flag.uCoords;
      const effSpeed = flag.speed * flutterSpeedMult;
      const effAmp = flag.amplitude * flutterAmpMult;

      for (let i = 0; i < posAttr.count; i++) {
        const u = uCoords[i];
        const env = u * Math.sqrt(u);
        const wave = Math.sin(elapsed * effSpeed - u * 5.2 + flag.phase);
        const flutter = Math.cos(elapsed * (effSpeed * 1.7) - u * 8.5 + flag.phase) * 0.25;
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const bz = base[i * 3 + 2];

        posAttr.setXYZ(
          i,
          bx,
          by + (wave * 0.14 + flutter * 0.08 + droop) * env,
          bz + (wave + flutter) * effAmp * env
        );
      }
      posAttr.needsUpdate = true;
      flag.geometry.computeVertexNormals();
    }

    // Subtle warm breathing flicker on tower lanterns
    for (const lantern of lanternPulses) {
      const pulse = 1 + 0.08 * Math.sin(elapsed * 4.2 + lantern.phase);
      lantern.coreMat.emissiveIntensity = 1.8 * pulse;
      lantern.halo.scale.setScalar(0.95 + 0.1 * pulse);
    }
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;

    world.removeRigidBody(groundBody);
    scene.remove(group);

    for (const geo of geometries) {
      geo.dispose();
    }
    geometries.clear();

    for (const mat of materials) {
      mat.dispose();
    }
    materials.clear();

    for (const tex of textures) {
      tex.dispose();
    }
    textures.clear();
  };

  return { group, setWind, update, dispose };
}
