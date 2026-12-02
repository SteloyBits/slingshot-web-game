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

export const ARMORED_PALETTE: TargetPalette = {
  outer: '#475569',
  mid: '#94a3b8',
  inner: '#334155',
  bullseye: '#f97316',
  edge: 0x334155,
  shardColors: [0x64748b, 0x94a3b8, 0xf97316, 0xfef08a, 0x1e293b],
};

export const RESONATOR_PALETTE: TargetPalette = {
  outer: '#059669',
  mid: '#d1fae5',
  inner: '#10b981',
  bullseye: '#67e8f9',
  edge: 0x047857,
  shardColors: [0x10b981, 0x67e8f9, 0x34d399, 0xd1fae5, 0x065f46],
};

export const POPUP_PALETTE: TargetPalette = {
  outer: '#7c3aed',
  mid: '#f5f3ff',
  inner: '#8b5cf6',
  bullseye: '#fde047',
  edge: 0x5b21b6,
  shardColors: [0x7c3aed, 0xf5f3ff, 0xa78bfa, 0xfde047, 0x4c1d95],
};

export const HAZARD_PALETTE: TargetPalette = {
  outer: '#18181b',
  mid: '#dc2626',
  inner: '#27272a',
  bullseye: '#ef4444',
  edge: 0x991b1b,
  shardColors: [0x18181b, 0xdc2626, 0x7f1d1d, 0x3f3f46],
};

export type SpecialFaceKind = 'armored' | 'armored-cracked' | 'resonator' | 'hazard';

export function createSpecialTargetFaceTexture(kind: SpecialFaceKind): THREE.CanvasTexture {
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
  const r = size / 2;

  if (kind === 'armored') {
    // Riveted steel plate with recessed amber core
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f97316';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
    ctx.fill();

    // 8 steel rivets around outer collar
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  } else if (kind === 'armored-cracked') {
    // Exposed glowing molten core with jagged fracture cracks
    ctx.fillStyle = '#7c2d12';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, r * 0.9);
    grad.addColorStop(0, '#fef08a');
    grad.addColorStop(0.42, '#f97316');
    grad.addColorStop(1, '#9a3412');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.86, 0, Math.PI * 2);
    ctx.fill();

    // Dark fracture lines
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 8;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
      ctx.lineTo(cx + Math.cos(a + 0.14) * r * 0.55, cy + Math.sin(a + 0.14) * r * 0.55);
      ctx.lineTo(cx + Math.cos(a - 0.08) * r * 0.92, cy + Math.sin(a - 0.08) * r * 0.92);
      ctx.stroke();
    }
  } else if (kind === 'resonator') {
    // Emerald & cyan energy resonator with lightning bolt emblem
    const grad = ctx.createRadialGradient(cx, cy, 16, cx, cy, r);
    grad.addColorStop(0, '#ecfeff');
    grad.addColorStop(0.32, '#22d3ee');
    grad.addColorStop(0.68, '#10b981');
    grad.addColorStop(1, '#065f46');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#d1fae5';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    // Lightning bolt in center
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx + 18, cy - 115);
    ctx.lineTo(cx - 58, cy + 8);
    ctx.lineTo(cx - 4, cy + 8);
    ctx.lineTo(cx - 22, cy + 115);
    ctx.lineTo(cx + 58, cy - 10);
    ctx.lineTo(cx + 4, cy - 10);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'hazard') {
    // High-contrast crimson/charcoal hazard disk with bold warning X
    ctx.fillStyle = '#18181b';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 24, 0, Math.PI * 2);
    ctx.stroke();

    // Bold crimson & white X
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 44;
    ctx.beginPath();
    ctx.moveTo(cx - 108, cy - 108);
    ctx.lineTo(cx + 108, cy + 108);
    ctx.moveTo(cx + 108, cy - 108);
    ctx.lineTo(cx - 108, cy + 108);
    ctx.stroke();

    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(cx - 108, cy - 108);
    ctx.lineTo(cx + 108, cy + 108);
    ctx.moveTo(cx + 108, cy - 108);
    ctx.lineTo(cx - 108, cy + 108);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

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
