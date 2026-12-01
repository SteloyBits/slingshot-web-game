import * as THREE from 'three';

export interface TargetPalette {
  outer: string;
  mid: string;
  inner: string;
  bullseye: string;
  edge: number;
  shardColors: number[];
}

export const CLASSIC_PALETTE: TargetPalette = {
  outer: '#dc2626',
  mid: '#f8fafc',
  inner: '#ef4444',
  bullseye: '#facc15',
  edge: 0xb91c1c,
  shardColors: [0xdc2626, 0xf8fafc, 0xef4444, 0xfacc15, 0x7f1d1d],
};

export const GOLD_PALETTE: TargetPalette = {
  outer: '#d97706',
  mid: '#fef3c7',
  inner: '#f59e0b',
  bullseye: '#ffffff',
  edge: 0x92400e,
  shardColors: [0xf59e0b, 0xfef3c7, 0xd97706, 0xfde047, 0x78350f],
};

export const TEAL_PALETTE: TargetPalette = {
  outer: '#0284c7',
  mid: '#f0f9ff',
  inner: '#0ea5e9',
  bullseye: '#fbbf24',
  edge: 0x0369a1,
  shardColors: [0x0284c7, 0xf0f9ff, 0x38bdf8, 0xfbbf24, 0x0c4a6e],
};

export function createTargetFaceTexture(palette: TargetPalette): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2;

  const rings: Array<{ r: number; color: string }> = [
    { r: 1.0, color: palette.outer },
    { r: 0.78, color: palette.mid },
    { r: 0.56, color: palette.inner },
    { r: 0.35, color: palette.mid },
    { r: 0.19, color: palette.bullseye },
  ];

  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * ring.r, 0, Math.PI * 2);
    ctx.fillStyle = ring.color;
    ctx.fill();
  }

  // Subtle concentric scoring grooves
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.lineWidth = 3;
  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * ring.r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Subtle gloss sheen
  const grad = ctx.createRadialGradient(cx - 85, cy - 95, 16, cx, cy, maxR);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.26)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0.18)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
  ctx.fill();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7c4a26';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 60; i++) {
      const y = (i / 60) * 256;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(54, 29, 12, 0.28)' : 'rgba(161, 108, 63, 0.22)';
      ctx.lineWidth = 2 + (i % 4);
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.04 + i) * 3.5);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRangeGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Mowed turf stripes
    const stripes = 8;
    const stripeH = size / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#3f6a3c' : '#385f36';
      ctx.fillRect(0, i * stripeH, size, stripeH);
    }

    // Subtle soil/grass speckles
    for (let i = 0; i < 2400; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      ctx.fillStyle =
        Math.random() > 0.5 ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 32, 15, 0.08)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
