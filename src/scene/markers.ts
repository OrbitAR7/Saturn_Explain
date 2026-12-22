import * as THREE from 'three';

let glow: THREE.Texture | null = null;

/** A soft round glow (canvas-generated). */
export function glowTexture(): THREE.Texture {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.2, 'rgba(255,255,255,1)');
  grd.addColorStop(0.27, 'rgba(255,255,255,0.16)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.05)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glow = new THREE.CanvasTexture(c);
  glow.colorSpace = THREE.SRGBColorSpace;
  return glow;
}

/** A glowing point of constant screen size (size as a fraction of the view height). */
export function marker(color: THREE.ColorRepresentation, size = 0.03, opacity = 1): THREE.Sprite {
  const m = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    sizeAttenuation: false,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.renderOrder = 5;
  return s;
}

/** A thin ring that a chapter can expand and fade, constant screen size. */
export function pulse(color: THREE.ColorRepresentation): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'white';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(64, 64, 58, 0, 7);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color, sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false }));
  s.renderOrder = 6;
  s.visible = false;
  return s;
}
