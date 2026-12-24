import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ============================================================
// SAMURAI QUEST 3D — Action-Adventure Arena Combat Engine
// Built for みんなの日本語 CSI (zero external assets / CDNs)
// ============================================================

const ARENA_RADIUS = 19.6;
const PLAYER_MAX_R = 17.5;
const ENEMY_MAX_R = 17.8;

const GRAVITY = 28;
const PLAYER_MAX_HP = 100;
const PLAYER_MAX_SPIRIT = 100;
const SPECIAL_COST = 50;
const DASH_COOLDOWN = 1.1;
const DASH_DURATION = 0.24;

// Pre-allocated scratch math helpers (never allocate inside frame loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _camLookCur = new THREE.Vector3();
const _dummyObj = new THREE.Object3D();
const _colorTmp = new THREE.Color();

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * clamp(t, 0, 1);
}

function angleDiffAbs(a, b) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff);
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

// ============================================================
// Procedural Canvas Textures (No external image URLs)
// ============================================================
function createCourtyardTexture(maxAniso) {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  // Base warm-slate stone gradient
  const baseGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, size * 0.5);
  baseGrad.addColorStop(0, '#dbd4c6');
  baseGrad.addColorStop(0.45, '#c7bfb0');
  baseGrad.addColorStop(0.78, '#afa696');
  baseGrad.addColorStop(1, '#7e786b');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle stone grain speckles
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = Math.random() * 2.2 + 0.5;
    const shade = Math.random() > 0.5 ? 'rgba(255,250,240,0.12)' : 'rgba(60,55,48,0.12)';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, r, r);
  }

  // Concentric paved slab rings
  const radii = [86, 170, 260, 355, 445, 502];
  ctx.strokeStyle = 'rgba(72,66,56,0.42)';
  ctx.lineWidth = 4;
  radii.forEach((rad, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();

    // Radial stone joints inside ring
    const prevR = idx === 0 ? 0 : radii[idx - 1];
    const segs = idx === 0 ? 8 : 12 + idx * 6;
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = 'rgba(76,70,60,0.34)';
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2 + (idx % 2) * 0.14;
      const x1 = cx + Math.cos(ang) * prevR;
      const y1 = cy + Math.sin(ang) * prevR;
      const x2 = cx + Math.cos(ang) * rad;
      const y2 = cy + Math.sin(ang) * rad;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Occasional darker/lighter slate variation
      if ((s + idx * 3) % 3 === 0) {
        const ang2 = ((s + 1) / segs) * Math.PI * 2 + (idx % 2) * 0.14;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rad - 2, ang + 0.01, ang2 - 0.01);
        ctx.arc(cx, cy, prevR + 2, ang2 - 0.01, ang + 0.01, true);
        ctx.closePath();
        ctx.fillStyle = s % 2 === 0 ? 'rgba(95,88,78,0.12)' : 'rgba(255,248,232,0.09)';
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.lineWidth = 4;
  });

  // Crimson-gold sanctuary compass crest at center
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, 82, 0, Math.PI * 2);
  ctx.fillStyle = '#c83e2b';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#e8b954';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 62, 0, Math.PI * 2);
  ctx.fillStyle = '#f2ead9';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#9e2a1e';
  ctx.stroke();

  // 8-point crest star (tomoe-inspired geometric compass)
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.lineTo(10, -14);
    ctx.lineTo(0, 0);
    ctx.lineTo(-10, -14);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#c83e2b' : '#2d3a4b';
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = '#e8b954';
  ctx.fill();
  ctx.restore();

  // Subtle moss speckles along outer rim
  for (let i = 0; i < 180; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = randRange(420, 508);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, randRange(4, 14), 0, Math.PI * 2);
    ctx.fillStyle = `rgba(92,126,68,${randRange(0.12, 0.34)})`;
    ctx.fill();
  }

  // Painted vermilion walkway stripes to north & south torii gates
  ctx.fillStyle = 'rgba(182,58,40,0.22)';
  ctx.fillRect(cx - 46, 0, 92, cy - 86);
  ctx.fillRect(cx - 46, cy + 86, 92, cy - 86);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAniso || 1);
  return tex;
}

function createGrassTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#5c7c48';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.48 ? 'rgba(116,154,78,0.38)' : 'rgba(62,88,46,0.35)';
    ctx.fillRect(x, y, 2, randRange(3, 8));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  return tex;
}

function createWordBadgeTexture(text, variant = 'enemy') {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 84;
  const ctx = c.getContext('2d');
  const label = String(text || '').trim().slice(0, 20) || '...';

  const padX = 14;
  const padY = 12;
  const rw = c.width - padX * 2;
  const rh = c.height - padY * 2;
  const r = 18;

  ctx.clearRect(0, 0, c.width, c.height);
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + rw - r, padY);
  ctx.quadraticCurveTo(padX + rw, padY, padX + rw, padY + r);
  ctx.lineTo(padX + rw, padY + rh - r);
  ctx.quadraticCurveTo(padX + rw, padY + rh, padX + rw - r, padY + rh);
  ctx.lineTo(padX + r, padY + rh);
  ctx.quadraticCurveTo(padX, padY + rh, padX, padY + rh - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  if (variant === 'scroll') {
    ctx.fillStyle = 'rgba(180, 83, 9, 0.94)';
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#fde68a';
    ctx.stroke();
    ctx.fillStyle = '#fef9c3';
  } else if (variant === 'boss') {
    ctx.fillStyle = 'rgba(69, 10, 10, 0.93)';
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#fca5a5';
    ctx.stroke();
    ctx.fillStyle = '#fff5f5';
  } else {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#f59e0b';
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
  }

  let fontSize = 30;
  if (label.length > 14) fontSize = 23;
  else if (label.length > 10) fontSize = 26;
  ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, c.width / 2, c.height / 2 + 1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPopupTexture(text, colorHex = '#fde047') {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 96;
  const ctx = c.getContext('2d');
  const label = String(text || '').trim().slice(0, 22);
  ctx.clearRect(0, 0, c.width, c.height);
  const fontSize = label.length > 14 ? 30 : 38;
  ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.92)';
  ctx.strokeText(label, c.width / 2, c.height / 2);
  ctx.fillStyle = colorHex;
  ctx.fillText(label, c.width / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function formatVocabEntry(raw) {
  if (!raw || !raw.arti) return null;
  const jp = String(raw.jp || raw.kana || raw.hiragana || '').trim();
  const kanji = String(raw.kanji || '').trim();
  const arti = String(raw.arti || '').trim();
  const hasKanji = kanji && kanji !== '-' && kanji !== jp;
  return {
    jp: hasKanji ? kanji : (jp || kanji),
    sub: hasKanji ? jp : '',
    arti
  };
}

function createShadowBlobTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(20,16,24,0.52)');
  g.addColorStop(0.55, 'rgba(20,16,24,0.22)');
  g.addColorStop(1, 'rgba(20,16,24,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#3b73b8') },
      midColor: { value: new THREE.Color('#8ec3e6') },
      horizonColor: { value: new THREE.Color('#f7d9b8') },
      sunDir: { value: new THREE.Vector3(0.45, 0.42, -0.78).normalize() },
      sunColor: { value: new THREE.Color('#fff2cc') }
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float pLen = length(position);
        vWorldDir = pLen > 0.0001 ? (position / pLen) : vec3(0.0, 1.0, 0.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldDir;
      void main() {
        float dirLen = length(vWorldDir);
        vec3 dir = dirLen > 0.0001 ? (vWorldDir / dirLen) : vec3(0.0, 1.0, 0.0);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.24, 0.85, h));
        float sunAmt = max(dot(dir, sunDir), 0.0001);
        float glow = sunAmt > 0.001 ? (pow(sunAmt, 14.0) * 0.28 + pow(sunAmt, 240.0) * 0.9) : 0.0;
        col += sunColor * glow;
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

function detectWebGlCapabilities() {
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = 1;
  probeCanvas.height = 1;
  const attrs = { failIfMajorPerformanceCaveat: false, alpha: false };
  let gl = null;
  let version = 0;
  try {
    gl = probeCanvas.getContext('webgl2', attrs);
    if (gl) version = 2;
  } catch (_) {}
  if (!gl) {
    try {
      gl = probeCanvas.getContext('webgl', attrs) || probeCanvas.getContext('experimental-webgl', attrs);
      if (gl) version = 1;
    } catch (_) {}
  }
  if (!gl) {
    return { supported: false, version: 0, isSoftwareGl: true, maxTextureSize: 1024 };
  }
  let isSoftwareGl = false;
  let maxTextureSize = 2048;
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const renStr = String(gl.getParameter(gl.RENDERER) || '');
    isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|ANGLE.*WARP/i.test(gpuStr + ' ' + renStr);
    const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
    if (Number.isFinite(maxTex) && maxTex > 0) maxTextureSize = maxTex;
  } catch (_) {
    isSoftwareGl = false;
  }
  try {
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
  } catch (_) {}
  return { supported: true, version, isSoftwareGl, maxTextureSize };
}

// ============================================================
// Procedural Web Audio SFX (Zero external audio dependencies)
// ============================================================
class CombatAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this._buildNoise();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch (_) {}
  }

  _buildNoise() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  _ok() {
    return !this.muted && this.ctx && this.ctx.state === 'running';
  }

  slash(comboStep = 1) {
    if (!this._ok() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseF = comboStep === 3 ? 640 : comboStep === 2 ? 1280 : 980;
    filter.frequency.setValueAtTime(baseF * 1.6, now);
    filter.frequency.exponentialRampToValueAtTime(baseF * 0.42, now + 0.14);
    filter.Q.value = comboStep === 3 ? 1.8 : 2.5;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(comboStep === 3 ? 0.22 : 0.14, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (comboStep === 3 ? 0.2 : 0.14));

    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.22);
  }

  hit(heavy = false) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = heavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 180 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 48 : 80, now + (heavy ? 0.14 : 0.09));

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.22 : 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.15 : 0.09));

    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  deflect() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [1320, 1980].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.15, now + 0.2);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(i === 0 ? 0.16 : 0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  dash() {
    if (!this._ok() || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(420, now);
    f.frequency.exponentialRampToValueAtTime(2200, now + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.16);
  }

  special() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(400, now);
      f.frequency.exponentialRampToValueAtTime(2600, now + 0.22);
      f.frequency.exponentialRampToValueAtTime(320, now + 0.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.2, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      src.connect(f).connect(g).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.5);
    }
    [440, 554, 659, 880].forEach((fr, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(fr, now + idx * 0.035);
      osc.frequency.exponentialRampToValueAtTime(fr * 1.25, now + 0.35);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.075, now + idx * 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + idx * 0.035);
      osc.stop(now + 0.44);
    });
  }

  thunder() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.55);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);

    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      const chime = this.ctx.createOscillator();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(f, now + 0.04 + idx * 0.04);
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.09, now + 0.04 + idx * 0.04);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      chime.connect(cg).connect(this.ctx.destination);
      chime.start(now + 0.04 + idx * 0.04);
      chime.stop(now + 0.58);
    });
  }

  shockwave() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.34);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  hurt() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  pickup(isHeal = true) {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    const notes = isHeal ? [587, 880] : [659, 987];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.065);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, now + i * 0.065);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28 + i * 0.06);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + i * 0.065);
      osc.stop(now + 0.36);
    });
  }

  bossGong() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [98, 146.8, 196].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + 1.0);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(i === 0 ? 0.18 : 0.09, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 1.1);
    });
  }

  waveClear() {
    if (!this._ok()) return;
    const now = this.ctx.currentTime;
    [392, 493.88, 587.33, 783.99].forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.12, now + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.38);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.4);
    });
  }

  dispose() {
    try {
      if (this.ctx) {
        this.ctx.close().catch(() => {});
        this.ctx = null;
      }
    } catch (_) {}
  }
}

// ============================================================
// Main 3D Adventure Combat Class
// ============================================================
export class SamuraiQuest3DGame {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.cb = callbacks;
    this.audio = new CombatAudio();

    // Game state
    this.status = 'idle'; // idle | playing | paused | vocab | gameover
    this.mode = 'adventure'; // adventure | vocab
    this.score = 0;
    this.wave = 1;
    this.kills = 0;
    this.bossKills = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.deflects = 0;
    this.thunderSlashes = 0;
    this.vocabCorrect = 0;
    this.vocabWrong = 0;
    this.runTime = 0;
    this.waveBanner = '';
    this.waveBannerTimer = 0;
    this.noticeText = '';
    this.noticeTimer = 0;
    this.waveDelayTimer = 0;
    this.pendingWaveStart = false;
    this.damageFlash = 0;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.enrageTimer = 0;
    this.hudEmitTimer = 0;

    // Live Vocabulary Hunt & Fever mode state
    this.vocabPool = [];
    this.targetWord = null;
    this.vocabHits = 0;
    this.vocabStreak = 0;
    this.learnedWords = [];
    this.feverTimer = 0;
    this.scrollSpawnTimer = 6.5;

    // Input state
    this.keys = new Set();
    this.touchMove = { x: 0, y: 0 };
    this.attackQueued = false;
    this.attackBufferTimer = 0;

    // Player runtime state
    this.playerState = {
      x: 0,
      z: 6,
      vx: 0,
      vz: 0,
      facing: Math.PI, // facing north (-Z)
      hp: PLAYER_MAX_HP,
      spirit: 40,
      invuln: 0,
      dashTimer: 0,
      dashCd: 0,
      dashDirX: 0,
      dashDirZ: -1,
      attackTimer: 0,
      attackDuration: 0,
      attackHitDone: false,
      comboStep: 0, // 0,1,2,3
      comboResetTimer: 0,
      specialTimer: 0,
      walkPhase: 0,
      flashTimer: 0
    };

    // Entity collections
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.shockwaves = [];
    this.particles = [];
    this.afterimages = [];
    this.lightningBolts = [];
    this.popups = [];

    // Petal instanced mesh data
    this.petalCount = 240;
    this.petalData = [];

    // Three.js core
    this.disposed = false;
    this.rafId = 0;
    this.pendingTimer = null;
    this.lastTime = 0;
    this.ambientTime = 0;
    this.isSoftwareGl = false;
    this.contextLost = false;
    this.maxTextureSize = 2048;
    this.renderErrorCount = 0;

    this._initScene();
    this._initSharedGeosAndMats();
    this._buildEnvironment();
    this._buildPlayer();
    this._buildPetals();
    this._bindEvents();

    this.lastTime = performance.now();
    this._emitHud(true);
    this._scheduleFrame();
  }

  _createRendererWithFallback(caps) {
    const attempts = [
      () => new THREE.WebGLRenderer({
        antialias: !caps.isSoftwareGl,
        powerPreference: caps.isSoftwareGl ? 'default' : 'high-performance',
        alpha: false,
        failIfMajorPerformanceCaveat: false
      }),
      () => new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'default',
        alpha: false,
        failIfMajorPerformanceCaveat: false
      }),
      () => {
        const canvas = document.createElement('canvas');
        const ctxAttrs = { antialias: false, alpha: false, depth: true, stencil: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false };
        const gl = canvas.getContext('webgl2', ctxAttrs)
          || canvas.getContext('webgl', ctxAttrs)
          || canvas.getContext('experimental-webgl', ctxAttrs);
        if (!gl) throw new Error('WebGL context unavailable');
        return new THREE.WebGLRenderer({ canvas, context: gl, antialias: false, alpha: false });
      }
    ];
    let lastErr = null;
    for (let i = 0; i < attempts.length; i++) {
      try {
        const r = attempts[i]();
        const gl = r.getContext ? r.getContext() : null;
        if (gl && !gl.isContextLost()) {
          return r;
        }
        try { r.dispose(); } catch (_) {}
      } catch (err) {
        lastErr = err;
      }
    }
    const finalErr = new Error('WEBGL_UNAVAILABLE: Browser tidak dapat membuat konteks WebGL.');
    finalErr.code = 'WEBGL_UNAVAILABLE';
    finalErr.cause = lastErr;
    throw finalErr;
  }

  _buildEnvironmentMap() {
    if (!this.renderer || !this.scene || this.contextLost) return;
    let pmrem = null;
    let roomEnv = null;
    try {
      if (this.envTex) {
        this.envTex.dispose();
        this.envTex = null;
      }
      pmrem = new THREE.PMREMGenerator(this.renderer);
      if (typeof pmrem.compileEquirectangularShader === 'function') {
        pmrem.compileEquirectangularShader();
      }
      roomEnv = new RoomEnvironment();
      const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      this.scene.environment = envTex;
      this.envTex = envTex;
    } catch (_) {
      this.scene.environment = null;
    } finally {
      if (roomEnv && typeof roomEnv.dispose === 'function') {
        try { roomEnv.dispose(); } catch (_) {}
      }
      if (pmrem && typeof pmrem.dispose === 'function') {
        try { pmrem.dispose(); } catch (_) {}
      }
    }
  }

  _initScene() {
    const w = Math.max(320, this.container.clientWidth || 800);
    const h = Math.max(240, this.container.clientHeight || 480);

    const caps = detectWebGlCapabilities();
    if (!caps.supported) {
      const err = new Error('WEBGL_UNAVAILABLE: WebGL tidak aktif atau tidak didukung di browser ini.');
      err.code = 'WEBGL_UNAVAILABLE';
      throw err;
    }
    this.isSoftwareGl = caps.isSoftwareGl;
    this.maxTextureSize = caps.maxTextureSize || 2048;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#a7cceb');
    this.scene.fog = new THREE.FogExp2('#e7d7c5', 0.0082);

    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.25, 280);
    this.camera.position.set(0, 12.5, 20.5);
    this.camera.lookAt(0, 1.2, 0);
    _camLookCur.set(0, 1.2, 0);

    this.renderer = this._createRendererWithFallback(caps);

    // Re-check active renderer string in case fallback selected a software adapter
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      const renStr = String(gl.getParameter(gl.RENDERER) || '');
      if (/SwiftShader|llvmpipe|softpipe|Software|Basic Render|ANGLE.*WARP/i.test(gpuStr + ' ' + renStr)) {
        this.isSoftwareGl = true;
      }
      const maxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
      if (Number.isFinite(maxTex) && maxTex > 0) this.maxTextureSize = maxTex;
    } catch (_) {}

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = this.renderer.capabilities && typeof this.renderer.capabilities.getMaxAnisotropy === 'function'
      ? Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1)
      : 1;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    // Environment map for crisp PBR katana/armor metallic highlights
    this._buildEnvironmentMap();

    // Sunlit Japanese sanctuary lighting rig
    const hemi = new THREE.HemisphereLight('#d9eeff', '#7c6f52', 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#fff1d2', 2.05);
    this.sunLight.position.set(22, 34, 18);
    if (!this.isSoftwareGl) {
      const shadowSize = Math.min(2048, this.maxTextureSize >= 2048 ? 2048 : 1024);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.sunLight.shadow.camera.near = 6;
      this.sunLight.shadow.camera.far = 92;
      const d = 24;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
    }
    this.scene.add(this.sunLight);

    const rim = new THREE.DirectionalLight('#b9d4ff', 0.55);
    rim.position.set(-20, 14, -22);
    this.scene.add(rim);

    // Sky dome
    const skyGeo = new THREE.SphereGeometry(210, 28, 18);
    const skyMat = createSkyDomeMaterial();
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);
  }

  _initSharedGeosAndMats() {
    this.shadowTex = createShadowBlobTexture();
    this.shadowGeo = new THREE.PlaneGeometry(1, 1);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false
    });

    this.sparkGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.projGeo = new THREE.SphereGeometry(0.36, 12, 10);
    this.lightningGeo = new THREE.CylinderGeometry(0.18, 0.42, 18, 6);
    this.afterimageGeo = new THREE.CylinderGeometry(0.32, 0.45, 1.85, 8);
    this.ringGeo = new THREE.RingGeometry(0.84, 1.0, 36);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.fillDiscGeo = new THREE.CircleGeometry(1.0, 32);
    this.fillDiscGeo.rotateX(-Math.PI / 2);

    this.hpBgGeo = new THREE.PlaneGeometry(1.5, 0.16);
    this.hpFillGeo = new THREE.PlaneGeometry(1.42, 0.11);
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: '#1b1d24', side: THREE.DoubleSide, depthTest: false });
    this.hpFillMatEnemy = new THREE.MeshBasicMaterial({ color: '#ef4444', side: THREE.DoubleSide, depthTest: false });
    this.hpFillMatElite = new THREE.MeshBasicMaterial({ color: '#f59e0b', side: THREE.DoubleSide, depthTest: false });

    this.fireballMat = new THREE.MeshStandardMaterial({
      color: '#ff6b1a',
      emissive: '#ff4500',
      emissiveIntensity: 1.5,
      roughness: 0.2
    });
    this.deflectedMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.9,
      roughness: 0.15
    });
    this.katanaMat = new THREE.MeshStandardMaterial({
      color: '#eef2f6',
      metalness: 0.94,
      roughness: 0.14
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: '#e5b84b',
      metalness: 0.85,
      roughness: 0.26
    });
  }

  _buildEnvironment() {
    // 1. Stone courtyard floor
    const floorTex = createCourtyardTexture(this.maxAniso);
    const floorGeo = new THREE.CylinderGeometry(ARENA_RADIUS, ARENA_RADIUS + 0.8, 1.4, 56);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.82,
      metalness: 0.06
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -0.7;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Lower cliff pedestal rim
    const cliffMat = new THREE.MeshStandardMaterial({ color: '#5c5852', roughness: 0.92, flatShading: true });
    const cliff = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_RADIUS + 0.7, ARENA_RADIUS + 2.6, 3.6, 32), cliffMat);
    cliff.position.y = -3.1;
    this.scene.add(cliff);

    // Outer mountain moat water
    const waterMat = new THREE.MeshStandardMaterial({
      color: '#3d7c8e',
      roughness: 0.22,
      metalness: 0.35
    });
    const water = new THREE.Mesh(new THREE.CircleGeometry(180, 48), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -2.2;
    this.scene.add(water);

    // Outer mossy shoreline & mountain terrace
    const grassTex = createGrassTexture();
    const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.92 });
    const shore = new THREE.Mesh(new THREE.RingGeometry(ARENA_RADIUS + 5.8, 110, 48), grassMat);
    shore.rotation.x = -Math.PI / 2;
    shore.position.y = -1.65;
    this.scene.add(shore);

    // Rolling stylized mountains surrounding the sanctuary
    const hillMatA = new THREE.MeshStandardMaterial({ color: '#567847', roughness: 0.9, flatShading: true });
    const hillMatB = new THREE.MeshStandardMaterial({ color: '#47654d', roughness: 0.92, flatShading: true });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const dist = randRange(44, 68);
      const rad = randRange(12, 22);
      const h = randRange(10, 24);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 8), i % 2 === 0 ? hillMatA : hillMatB);
      cone.position.set(Math.cos(a) * dist, h * 0.42 - 2, Math.sin(a) * dist);
      cone.rotation.y = Math.random() * Math.PI;
      this.scene.add(cone);
    }

    // Iconic distant Mt. Fuji in the north
    const fujiGroup = new THREE.Group();
    const fujiBase = new THREE.Mesh(
      new THREE.ConeGeometry(54, 42, 20),
      new THREE.MeshStandardMaterial({ color: '#566886', roughness: 0.9, flatShading: true })
    );
    fujiBase.position.y = 18;
    fujiGroup.add(fujiBase);
    const fujiSnow = new THREE.Mesh(
      new THREE.ConeGeometry(21, 16.6, 20),
      new THREE.MeshStandardMaterial({ color: '#f3f6fb', roughness: 0.65, flatShading: true })
    );
    fujiSnow.position.y = 30.8;
    fujiGroup.add(fujiSnow);
    fujiGroup.position.set(-6, -2, -126);
    this.scene.add(fujiGroup);

    // Balustrade stone rim posts + coping rails (leave North & South wide gate openings)
    const stonePostMat = new THREE.MeshStandardMaterial({ color: '#8f887d', roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#b53a2a', roughness: 0.68 });
    const postGeo = new THREE.BoxGeometry(0.75, 1.45, 0.75);
    const capGeo = new THREE.BoxGeometry(0.95, 0.22, 0.95);
    const totalSegs = 28;
    for (let i = 0; i < totalSegs; i++) {
      const a = (i / totalSegs) * Math.PI * 2;
      const x = Math.cos(a) * (ARENA_RADIUS - 0.55);
      const z = Math.sin(a) * (ARENA_RADIUS - 0.55);
      // Skip gate openings at North (-Z) and South (+Z)
      if (Math.abs(x) < 3.4) continue;

      const post = new THREE.Mesh(postGeo, stonePostMat);
      post.position.set(x, 0.72, z);
      post.castShadow = !this.isSoftwareGl;
      post.receiveShadow = true;
      this.scene.add(post);

      const cap = new THREE.Mesh(capGeo, this.goldMat);
      cap.position.set(x, 1.5, z);
      this.scene.add(cap);

      // Connect rail to next post if next isn't in gate
      const aNext = ((i + 1) / totalSegs) * Math.PI * 2;
      const nx = Math.cos(aNext) * (ARENA_RADIUS - 0.55);
      const nz = Math.sin(aNext) * (ARENA_RADIUS - 0.55);
      if (Math.abs(nx) >= 3.4) {
        const mx = (x + nx) * 0.5;
        const mz = (z + nz) * 0.5;
        const len = Math.hypot(nx - x, nz - z);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.24), railMat);
        rail.position.set(mx, 1.08, mz);
        rail.rotation.y = -Math.atan2(nz - z, nx - x);
        this.scene.add(rail);
      }
    }

    // Two grand vermilion Torii gates (North & South)
    this._buildToriiGate(0, -(ARENA_RADIUS - 0.6), 0);
    this._buildToriiGate(0, ARENA_RADIUS - 0.6, Math.PI);

    // 8 Stone Tōrō lanterns + festive glowing Chochin paper lanterns around the arena
    const lanternAngles = [0.42, 1.15, 1.98, 2.72, 3.55, 4.28, 5.12, 5.85];
    const chochinRed = new THREE.MeshStandardMaterial({
      color: '#e11d48',
      emissive: '#fb7185',
      emissiveIntensity: 0.72,
      roughness: 0.48
    });
    const chochinGold = new THREE.MeshStandardMaterial({
      color: '#f59e0b',
      emissive: '#fcd34d',
      emissiveIntensity: 0.75,
      roughness: 0.45
    });
    const chochinGeo = new THREE.SphereGeometry(0.42, 10, 8);
    lanternAngles.forEach((a, idx) => {
      const lx = Math.cos(a) * (ARENA_RADIUS - 1.4);
      const lz = Math.sin(a) * (ARENA_RADIUS - 1.4);
      this._buildStoneLantern(lx, lz);
      // Floating festive chochin lantern flanking the shrine rim
      const cx = Math.cos(a + 0.19) * (ARENA_RADIUS - 0.65);
      const cz = Math.sin(a + 0.19) * (ARENA_RADIUS - 0.65);
      if (Math.abs(cx) >= 3.6) {
        const lMesh = new THREE.Mesh(chochinGeo, idx % 2 === 0 ? chochinRed : chochinGold);
        lMesh.position.set(cx, 3.25 + (idx % 2) * 0.25, cz);
        lMesh.scale.set(0.88, 1.28, 0.88);
        this.scene.add(lMesh);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 8), this.goldMat);
        cap.position.set(cx, lMesh.position.y + 0.56, cz);
        this.scene.add(cap);
      }
    });

    // Stylized Sakura & Cedar grove around the outer shore
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d3629', roughness: 0.94 });
    const sakuraMats = [
      new THREE.MeshStandardMaterial({ color: '#f9b8c9', roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: '#f497b6', roughness: 0.78 }),
      new THREE.MeshStandardMaterial({ color: '#ffd4e0', roughness: 0.8 })
    ];
    const pineMat = new THREE.MeshStandardMaterial({ color: '#2f5d42', roughness: 0.86, flatShading: true });

    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + 0.1;
      const dist = randRange(ARENA_RADIUS + 7.2, ARENA_RADIUS + 18);
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      if (Math.abs(tx) < 5 && tz > 0) continue; // Keep camera view behind player open!
      if (i % 3 === 0) {
        this._buildPineTree(tx, -1.65, tz, trunkMat, pineMat, randRange(1.0, 1.45));
      } else {
        this._buildSakuraTree(tx, -1.65, tz, trunkMat, sakuraMats[i % sakuraMats.length], randRange(1.0, 1.5));
      }
    }
  }

  _buildToriiGate(x, z, rotY) {
    const g = new THREE.Group();
    const vermilion = new THREE.MeshStandardMaterial({ color: '#c63626', roughness: 0.56 });
    const darkRoof = new THREE.MeshStandardMaterial({ color: '#26242c', roughness: 0.65 });
    const baseStone = new THREE.MeshStandardMaterial({ color: '#4a4744', roughness: 0.9 });

    const pillarGeo = new THREE.CylinderGeometry(0.42, 0.48, 7.6, 14);
    [-3.1, 3.1].forEach((px) => {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.85, 12), baseStone);
      base.position.set(px, 0.42, 0);
      g.add(base);
      const pillar = new THREE.Mesh(pillarGeo, vermilion);
      pillar.position.set(px, 4.1, 0);
      pillar.castShadow = !this.isSoftwareGl;
      g.add(pillar);
    });

    const nuki = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.5, 0.52), vermilion);
    nuki.position.y = 6.35;
    g.add(nuki);

    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.68, 0.92), vermilion);
    kasagi.position.y = 7.75;
    kasagi.castShadow = !this.isSoftwareGl;
    g.add(kasagi);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(11.1, 0.34, 1.18), darkRoof);
    cap.position.y = 8.2;
    g.add(cap);

    // Center gold crest plaque
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.35, 0.25), darkRoof);
    plaque.position.y = 7.05;
    g.add(plaque);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.16, 0.29), this.goldMat);
    frame.position.y = 7.05;
    g.add(frame);

    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
  }

  _buildStoneLantern(x, z) {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: '#9c968b', roughness: 0.9 });
    const glow = new THREE.MeshStandardMaterial({
      color: '#ffe59c',
      emissive: '#ffaa33',
      emissiveIntensity: 1.5,
      roughness: 0.3
    });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 0.36, 6), stone);
    base.position.y = 0.18;
    g.add(base);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 1.55, 6), stone);
    post.position.y = 1.12;
    post.castShadow = !this.isSoftwareGl;
    g.add(post);
    const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.36, 0.26, 6), stone);
    tray.position.y = 1.98;
    g.add(tray);
    const firebox = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.56, 6), glow);
    firebox.position.y = 2.38;
    g.add(firebox);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.76, 0.55, 6), stone);
    roof.position.y = 2.92;
    roof.castShadow = !this.isSoftwareGl;
    g.add(roof);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), stone);
    finial.position.y = 3.24;
    g.add(finial);

    g.position.set(x, 0, z);
    this.scene.add(g);
  }

  _buildSakuraTree(x, y, z, trunkMat, leafMat, scale) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.55, 4.4, 8), trunkMat);
    trunk.position.y = 2.2;
    trunk.rotation.z = 0.08;
    g.add(trunk);

    const puffs = [
      [0, 5.2, 0, 2.3],
      [-1.5, 4.6, 0.6, 1.7],
      [1.6, 4.8, -0.5, 1.8],
      [0.4, 5.8, 1.1, 1.55],
      [-0.7, 5.5, -1.2, 1.5]
    ];
    puffs.forEach(([px, py, pz, r]) => {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), leafMat);
      m.position.set(px, py, pz);
      m.scale.set(1.1, 0.72, 1.1);
      g.add(m);
    });
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    this.scene.add(g);
  }

  _buildPineTree(x, y, z, trunkMat, pineMat, scale) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 3.6, 7), trunkMat);
    trunk.position.y = 1.8;
    g.add(trunk);
    for (let i = 0; i < 3; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.3 - i * 0.45, 2.7, 7), pineMat);
      cone.position.y = 3.6 + i * 1.65;
      g.add(cone);
    }
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    this.scene.add(g);
  }

  // ============================================================
  // Player: Samurai Kitsune (15-part articulated composite rig)
  // ============================================================
  _buildPlayer() {
    this.playerGroup = new THREE.Group();

    const indigoMat = new THREE.MeshStandardMaterial({ color: '#1d2d4e', roughness: 0.48, metalness: 0.35 });
    const crimsonMat = new THREE.MeshStandardMaterial({ color: '#c8342b', roughness: 0.55, metalness: 0.12 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f4f0e8', roughness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1d2028', roughness: 0.72 });

    this.playerBodyMat = indigoMat;

    // Ground contact shadow
    const sh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    sh.scale.set(2.05, 1, 2.05);
    sh.position.y = 0.03;
    this.playerGroup.add(sh);

    // Legs (animated pivots)
    this.legL = new THREE.Group();
    this.legL.position.set(-0.22, 0.85, 0);
    const lShin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.86, 0.32), darkMat);
    lShin.position.y = -0.42;
    this.legL.add(lShin);
    const lBoot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.42), crimsonMat);
    lBoot.position.set(0, -0.78, 0.06);
    this.legL.add(lBoot);
    this.playerGroup.add(this.legL);

    this.legR = new THREE.Group();
    this.legR.position.set(0.22, 0.85, 0);
    const rShin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.86, 0.32), darkMat);
    rShin.position.y = -0.42;
    this.legR.add(rShin);
    const rBoot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.42), crimsonMat);
    rBoot.position.set(0, -0.78, 0.06);
    this.legR.add(rBoot);
    this.playerGroup.add(this.legR);

    // Upper body pivot (tilts during dash / slam)
    this.playerTorso = new THREE.Group();
    this.playerTorso.position.y = 0.85;
    this.playerGroup.add(this.playerTorso);

    // Armor skirt plates (kusazuri)
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 0.46, 8), indigoMat);
    skirt.position.y = 0.08;
    skirt.castShadow = !this.isSoftwareGl;
    this.playerTorso.add(skirt);

    // Obi belt
    const obi = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.18, 12), crimsonMat);
    obi.position.y = 0.32;
    this.playerTorso.add(obi);

    // Cuirass chest
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.78, 0.54), indigoMat);
    chest.position.y = 0.74;
    chest.castShadow = !this.isSoftwareGl;
    this.playerTorso.add(chest);

    const chestTrim = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.52, 0.58), this.goldMat);
    chestTrim.position.y = 0.76;
    this.playerTorso.add(chestTrim);

    // Pauldrons (sode)
    [-0.58, 0.58].forEach((px) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.5), crimsonMat);
      p.position.set(px, 0.92, 0);
      p.rotation.z = px < 0 ? 0.25 : -0.25;
      p.castShadow = !this.isSoftwareGl;
      this.playerTorso.add(p);
    });

    // Head + Kitsune Kabuto Mask
    const head = new THREE.Group();
    head.position.set(0, 1.44, 0);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.35, 14, 12), whiteMat);
    skull.castShadow = !this.isSoftwareGl;
    head.add(skull);

    // Kabuto helmet dome
    const helm = new THREE.Mesh(
      new THREE.SphereGeometry(0.39, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      indigoMat
    );
    helm.position.y = 0.05;
    head.add(helm);

    // Gold crescent crest (maedate)
    const crest = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 6, 14, Math.PI * 1.1), this.goldMat);
    crest.position.set(0, 0.28, 0.34);
    crest.rotation.z = Math.PI * 0.95;
    head.add(crest);

    // Fox ears
    [-0.22, 0.22].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 4), whiteMat);
      ear.position.set(ex, 0.46, 0.04);
      ear.rotation.z = ex < 0 ? 0.22 : -0.22;
      head.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 4), crimsonMat);
      inner.position.set(ex, 0.44, 0.09);
      inner.rotation.z = ex < 0 ? 0.22 : -0.22;
      head.add(inner);
    });

    // Mask eyes (facing +Z in local model space)
    [-0.12, 0.12].forEach((ex) => {
      const eye = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.045, 0.05), crimsonMat);
      eye.position.set(ex, 0.02, 0.33);
      eye.rotation.z = ex < 0 ? -0.18 : 0.18;
      head.add(eye);
    });
    this.playerTorso.add(head);

    // Flowing scarf (animated)
    this.scarfSeg1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.65), crimsonMat);
    this.scarfSeg1.position.set(0, 1.16, -0.45);
    this.playerTorso.add(this.scarfSeg1);

    this.scarfSeg2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.7), crimsonMat);
    this.scarfSeg2.position.set(0, 1.04, -0.98);
    this.playerTorso.add(this.scarfSeg2);

    // Scabbard on left hip
    const saya = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 1.35), darkMat);
    saya.position.set(-0.52, 0.32, -0.18);
    saya.rotation.x = 0.28;
    this.playerTorso.add(saya);

    // Katana sword arm pivot
    this.swordPivot = new THREE.Group();
    this.swordPivot.position.set(0, 0.85, 0);
    this.playerTorso.add(this.swordPivot);

    const bladeGroup = new THREE.Group();
    bladeGroup.position.set(0.66, 0.02, 0.45);
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.46, 8), darkMat);
    hilt.rotation.x = Math.PI / 2;
    bladeGroup.add(hilt);
    const tsuba = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 12), this.goldMat);
    tsuba.rotation.x = Math.PI / 2;
    tsuba.position.z = 0.23;
    bladeGroup.add(tsuba);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.12, 2.05), this.katanaMat);
    blade.position.set(0, 0.02, 1.26);
    bladeGroup.add(blade);
    this.swordPivot.add(bladeGroup);

    // Dynamic glowing slash arc mesh
    const slashGeo = new THREE.RingGeometry(1.5, 3.65, 22, 1, -Math.PI * 0.48, Math.PI * 0.96);
    slashGeo.rotateX(-Math.PI / 2);
    this.slashMat = new THREE.MeshBasicMaterial({
      color: '#fff3c4',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.slashArc = new THREE.Mesh(slashGeo, this.slashMat);
    this.slashArc.position.y = 1.25;
    this.playerGroup.add(this.slashArc);

    // Sakura Storm vortex rings
    this.stormGroup = new THREE.Group();
    this.stormGroup.visible = false;
    const stormRing1 = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 5.4, 32),
      new THREE.MeshBasicMaterial({
        color: '#ff9ec2',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    stormRing1.rotation.x = -Math.PI / 2;
    stormRing1.position.y = 1.05;
    this.stormGroup.add(stormRing1);

    const stormRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(4.1, 0.24, 8, 32),
      new THREE.MeshBasicMaterial({
        color: '#ffe08a',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    stormRing2.rotation.x = Math.PI / 2;
    stormRing2.position.y = 1.35;
    this.stormGroup.add(stormRing2);
    this.playerGroup.add(this.stormGroup);

    // Sakura Fever 2x golden-pink aura ring around player
    this.feverRing = new THREE.Mesh(
      new THREE.RingGeometry(1.15, 1.85, 28),
      new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.feverRing.rotation.x = -Math.PI / 2;
    this.feverRing.position.y = 0.08;
    this.feverRing.visible = false;
    this.playerGroup.add(this.feverRing);

    this.playerGroup.position.set(this.playerState.x, 0, this.playerState.z);
    this.scene.add(this.playerGroup);
  }

  _buildPetals() {
    const petalGeo = new THREE.PlaneGeometry(0.28, 0.16);
    const petalMat = new THREE.MeshBasicMaterial({
      color: '#ffd1df',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85
    });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, this.petalCount);
    this.petalMesh.frustumCulled = false;
    this.scene.add(this.petalMesh);

    for (let i = 0; i < this.petalCount; i++) {
      this.petalData.push({
        x: randRange(-26, 26),
        y: randRange(1.2, 16),
        z: randRange(-26, 26),
        sx: randRange(0.4, 1.4),
        sy: randRange(0.55, 1.25),
        phase: Math.random() * Math.PI * 2,
        rotSpeed: randRange(1.2, 3.2),
        scale: randRange(0.75, 1.45)
      });
    }
  }

  // ============================================================
  // Enemy Builders (4 distinct archetypes)
  // ============================================================
  _createEnemyHpBar(yOffset, scaleX = 1, isElite = false) {
    const wrap = new THREE.Group();
    wrap.position.y = yOffset;
    const bg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    bg.renderOrder = 10;
    wrap.add(bg);
    const fill = new THREE.Mesh(this.hpFillGeo, isElite ? this.hpFillMatElite : this.hpFillMatEnemy);
    fill.position.z = 0.01;
    fill.renderOrder = 11;
    wrap.add(fill);
    wrap.scale.set(scaleX, 1, 1);
    wrap.visible = false;
    return { wrap, fill };
  }

  _spawnEnemy(type, x, z, waveScale = 1) {
    const g = new THREE.Group();
    const isBoss = type === 'boss';
    const sh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    sh.position.y = 0.03;

    let bodyMat;
    let maxHp = 40;
    let speed = 3.8;
    let radius = 0.85;
    let scoreVal = 40;
    let spiritVal = 12;
    let damage = 10;
    let hpY = 2.4;
    let hpScale = 1;
    let telegraphRing = null;
    let telegraphFill = null;

    if (type === 'daruma') {
      // Fast crimson melee Yokai
      maxHp = Math.round(38 * waveScale);
      speed = 4.35 + Math.min(2.2, this.wave * 0.16);
      radius = 0.82;
      scoreVal = 50;
      spiritVal = 14;
      damage = 11;
      sh.scale.set(1.75, 1, 1.75);
      hpY = 2.2;

      bodyMat = new THREE.MeshStandardMaterial({ color: '#c42724', roughness: 0.42, metalness: 0.1 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.76, 14, 12), bodyMat);
      body.position.y = 0.88;
      body.scale.set(1, 1.08, 0.96);
      body.castShadow = !this.isSoftwareGl;
      g.add(body);

      const faceMat = new THREE.MeshStandardMaterial({ color: '#f5dec2', roughness: 0.55 });
      const face = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 10), faceMat);
      face.position.set(0, 1.02, 0.46);
      face.scale.set(1.12, 0.84, 0.55);
      g.add(face);

      const eyeMat = new THREE.MeshBasicMaterial({ color: '#111111' });
      [-0.18, 0.18].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), eyeMat);
        eye.position.set(ex, 1.07, 0.68);
        g.add(eye);
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.45, 6), this.goldMat);
        horn.position.set(ex * 1.6, 1.64, 0.08);
        horn.rotation.z = ex < 0 ? 0.35 : -0.35;
        g.add(horn);
      });

      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.075, 6, 16), this.goldMat);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.y = 0.62;
      g.add(stripe);
    } else if (type === 'oniMage') {
      // Ranged violet spirit shooting deflectable fireballs
      maxHp = Math.round(48 * waveScale);
      speed = 3.1 + Math.min(1.3, this.wave * 0.1);
      radius = 0.9;
      scoreVal = 85;
      spiritVal = 18;
      damage = 14;
      sh.scale.set(1.9, 1, 1.9);
      hpY = 3.0;

      bodyMat = new THREE.MeshStandardMaterial({ color: '#583082', roughness: 0.48, metalness: 0.2 });
      const robe = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.0, 8), bodyMat);
      robe.position.y = 1.1;
      robe.castShadow = !this.isSoftwareGl;
      g.add(robe);

      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), bodyMat);
      hood.position.y = 2.05;
      g.add(hood);

      const mask = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.42, 0.18),
        new THREE.MeshStandardMaterial({ color: '#f2e8dc', roughness: 0.4 })
      );
      mask.position.set(0, 2.02, 0.36);
      g.add(mask);

      const glowEye = new THREE.MeshBasicMaterial({ color: '#ff8a24' });
      [-0.12, 0.12].forEach((ex) => {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), glowEye);
        e.position.set(ex, 2.05, 0.46);
        g.add(e);
        const h = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.42, 5), this.goldMat);
        h.position.set(ex * 2.1, 2.48, 0.12);
        h.rotation.z = ex < 0 ? 0.25 : -0.25;
        g.add(h);
      });

      // Arcane staff with glowing orb
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), this.goldMat);
      staff.position.set(0.72, 1.35, 0.35);
      g.add(staff);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), this.fireballMat);
      orb.position.set(0.72, 2.55, 0.35);
      g.add(orb);
    } else if (type === 'golem') {
      // Heavy armored Samurai Golem with expanding shockwave slam
      maxHp = Math.round(115 * waveScale);
      speed = 2.35 + Math.min(1.0, this.wave * 0.08);
      radius = 1.25;
      scoreVal = 140;
      spiritVal = 24;
      damage = 20;
      sh.scale.set(2.9, 1, 2.9);
      hpY = 3.55;
      hpScale = 1.3;

      bodyMat = new THREE.MeshStandardMaterial({ color: '#333b4a', roughness: 0.42, metalness: 0.72 });
      const torso = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.65, 1.2), bodyMat);
      torso.position.y = 1.5;
      torso.castShadow = !this.isSoftwareGl;
      g.add(torso);

      [-0.52, 0.52].forEach((lx) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, 0.68), bodyMat);
        leg.position.set(lx, 0.42, 0);
        g.add(leg);
      });

      [-1.12, 1.12].forEach((px) => {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.88, 1.1), this.goldMat);
        p.position.set(px, 2.02, 0);
        p.rotation.z = px < 0 ? 0.16 : -0.16;
        g.add(p);
      });

      const helm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.74, 0.85), bodyMat);
      helm.position.y = 2.68;
      g.add(helm);
      const visor = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.14, 0.1),
        new THREE.MeshBasicMaterial({ color: '#ffae2b' })
      );
      visor.position.set(0, 2.68, 0.44);
      g.add(visor);

      // Kanabo iron war club
      const club = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.14, 2.45, 8), bodyMat);
      club.position.set(1.22, 1.4, 0.72);
      club.rotation.x = 0.55;
      g.add(club);

      // Ground shockwave warning circle
      telegraphRing = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false })
      );
      telegraphFill = new THREE.Mesh(
        this.fillDiscGeo,
        new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
      );
      telegraphRing.position.y = 0.05;
      telegraphFill.position.y = 0.04;
      telegraphRing.visible = false;
      telegraphFill.visible = false;
      g.add(telegraphRing, telegraphFill);
    } else {
      // GIANT BOSS: Raja Oni Merah
      maxHp = Math.round(440 * waveScale);
      speed = 3.25 + Math.min(1.4, this.wave * 0.08);
      radius = 1.95;
      scoreVal = 650;
      spiritVal = 45;
      damage = 22;
      sh.scale.set(4.5, 1, 4.5);
      hpY = 4.9;
      hpScale = 1.8;

      bodyMat = new THREE.MeshStandardMaterial({ color: '#9e1c24', roughness: 0.42, metalness: 0.25 });
      const legs = [-0.72, 0.72];
      legs.forEach((lx) => {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.45, 10), bodyMat);
        l.position.set(lx, 0.72, 0);
        g.add(l);
      });

      const loin = new THREE.Mesh(
        new THREE.CylinderGeometry(1.18, 1.35, 0.9, 12),
        new THREE.MeshStandardMaterial({ color: '#e6a825', roughness: 0.7 })
      );
      loin.position.y = 1.42;
      g.add(loin);

      const torso = new THREE.Mesh(new THREE.BoxGeometry(2.55, 2.15, 1.65), bodyMat);
      torso.position.y = 2.68;
      torso.castShadow = !this.isSoftwareGl;
      g.add(torso);

      const harness = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.14, 8, 18), this.goldMat);
      harness.position.set(0, 2.65, 0.18);
      harness.rotation.y = Math.PI / 2;
      harness.rotation.x = 0.65;
      g.add(harness);

      [-1.72, 1.72].forEach((px) => {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.6, 0.92), bodyMat);
        arm.position.set(px, 2.65, 0.15);
        arm.rotation.z = px < 0 ? 0.18 : -0.18;
        g.add(arm);
        const pad = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.65, 1.25), this.goldMat);
        pad.position.set(px, 3.45, 0);
        g.add(pad);
      });

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.88, 14, 12), bodyMat);
      head.position.y = 4.18;
      g.add(head);

      // Blazing fierce eyes
      [-0.32, 0.32].forEach((ex) => {
        const eye = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.12, 0.12),
          new THREE.MeshBasicMaterial({ color: '#fff066' })
        );
        eye.position.set(ex, 4.24, 0.78);
        eye.rotation.z = ex < 0 ? -0.25 : 0.25;
        g.add(eye);
        // Giant curved ivory-gold horns
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.35, 8), this.goldMat);
        horn.position.set(ex * 1.9, 5.05, 0.18);
        horn.rotation.z = ex < 0 ? 0.42 : -0.42;
        horn.rotation.x = 0.22;
        g.add(horn);
      });

      // Dark spiky mane
      const mane = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.95, 0),
        new THREE.MeshStandardMaterial({ color: '#1b1821', roughness: 0.9 })
      );
      mane.position.set(0, 4.25, -0.58);
      mane.scale.set(1.25, 1.35, 0.8);
      g.add(mane);

      // Blazing giant kanabo club
      const club = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.22, 3.9, 10),
        new THREE.MeshStandardMaterial({ color: '#2b242c', emissive: '#991b1b', emissiveIntensity: 0.45, roughness: 0.5 })
      );
      club.position.set(1.9, 2.25, 1.0);
      club.rotation.x = 0.6;
      g.add(club);

      // Boss ground warning ring
      telegraphRing = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false })
      );
      telegraphFill = new THREE.Mesh(
        this.fillDiscGeo,
        new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
      );
      telegraphRing.position.y = 0.06;
      telegraphFill.position.y = 0.05;
      telegraphRing.visible = false;
      telegraphFill.visible = false;
      g.add(telegraphRing, telegraphFill);
    }

    g.add(sh);
    const hpBar = isBoss ? null : this._createEnemyHpBar(hpY, hpScale, type === 'golem');
    if (hpBar) g.add(hpBar.wrap);

    g.position.set(x, 0, z);
    this.scene.add(g);

    const bossTier = Math.max(1, Math.floor(this.wave / 3));
    const bossNames = ['Raja Oni Merah', 'Raja Oni Besi', 'Shogun Oni Abadi', 'Dewa Oni Murka'];
    const bossName = bossNames[Math.min(bossNames.length - 1, bossTier - 1)];

    const badgeY = isBoss ? 5.65 : type === 'golem' ? 4.15 : type === 'oniMage' ? 3.6 : 2.75;
    const wordSpriteMat = new THREE.SpriteMaterial({ transparent: true, depthTest: false });
    const wordSprite = new THREE.Sprite(wordSpriteMat);
    wordSprite.position.y = badgeY;
    wordSprite.scale.set(isBoss ? 3.6 : 2.75, isBoss ? 0.94 : 0.72, 1);
    wordSprite.renderOrder = 12;
    wordSprite.visible = false;
    g.add(wordSprite);

    const enemy = {
      type,
      isBoss,
      name: isBoss ? bossName : type,
      group: g,
      bodyMat,
      baseColor: bodyMat.color.clone(),
      x,
      z,
      vx: 0,
      vz: 0,
      facing: 0,
      hp: maxHp,
      maxHp,
      speed,
      radius,
      scoreVal,
      spiritVal,
      damage,
      state: 'chase', // chase | telegraph | attack | recover
      stateTimer: randRange(0.4, 1.3),
      attackCooldown: randRange(1.0, 2.2),
      attackType: 'lunge', // lunge | fireball | shockwave | barrage
      flashTimer: 0,
      bobPhase: Math.random() * Math.PI * 2,
      enraged: false,
      slamRadius: isBoss ? 6.2 : 4.2,
      telegraphRing,
      telegraphFill,
      hpBar,
      wordSprite,
      wordSpriteMat,
      wordMeaning: '',
      isTargetWord: false
    };
    this.enemies.push(enemy);
    this._spawnBurst(x, 1.2, z, isBoss ? '#ff3b30' : '#ff9944', isBoss ? 22 : 9, isBoss ? 6.5 : 3.5);
    return enemy;
  }

  _setEnemyWordBadge(e, text, isTarget) {
    if (!e || !e.wordSprite || !e.wordSpriteMat) return;
    if (e.wordSpriteMat.map) {
      e.wordSpriteMat.map.dispose();
      e.wordSpriteMat.map = null;
    }
    e.wordMeaning = text || '';
    e.isTargetWord = !!isTarget;
    if (!text) {
      e.wordSprite.visible = false;
      return;
    }
    e.wordSpriteMat.map = createWordBadgeTexture(text, e.isBoss ? 'boss' : 'enemy');
    e.wordSpriteMat.needsUpdate = true;
    e.wordSprite.visible = true;
  }

  _loadVocabPool() {
    this.vocabPool = [];
    if (typeof this.cb.getVocabPool === 'function') {
      const raw = this.cb.getVocabPool();
      if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i++) {
          const f = formatVocabEntry(raw[i]);
          if (f && f.arti && f.jp) this.vocabPool.push(f);
        }
      }
    }
  }

  _pickNextTargetWord(refreshEnemies = true) {
    if (!this.vocabPool.length) {
      this.targetWord = null;
      return;
    }
    let next = this.vocabPool[Math.floor(Math.random() * this.vocabPool.length)];
    if (this.vocabPool.length > 1 && this.targetWord && next.arti === this.targetWord.arti) {
      next = this.vocabPool[(this.vocabPool.indexOf(next) + 1) % this.vocabPool.length];
    }
    this.targetWord = next;
    if (refreshEnemies && this.enemies.length > 0) {
      this._assignWaveWords();
    }
  }

  _assignWaveWords() {
    if (!this.targetWord || !this.enemies.length) return;
    const distractors = [];
    for (let i = 0; i < this.vocabPool.length; i++) {
      const w = this.vocabPool[i];
      if (w.arti !== this.targetWord.arti && !distractors.includes(w.arti)) {
        distractors.push(w.arti);
      }
    }
    // Shuffle distractors
    for (let i = distractors.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = distractors[i];
      distractors[i] = distractors[j];
      distractors[j] = tmp;
    }

    // Choose 1 or 2 enemies to hold the matching Target Kata meaning
    const nonBoss = this.enemies.filter((en) => !en.isBoss);
    const poolForTarget = nonBoss.length > 0 ? nonBoss : this.enemies;
    const targetCount = poolForTarget.length >= 6 ? 2 : 1;
    const targetSet = new Set();
    let guard = 0;
    while (targetSet.size < Math.min(targetCount, poolForTarget.length) && guard < 20) {
      guard++;
      targetSet.add(poolForTarget[Math.floor(Math.random() * poolForTarget.length)]);
    }

    let dIdx = 0;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (targetSet.has(e)) {
        this._setEnemyWordBadge(e, this.targetWord.arti, true);
      } else {
        const wrong = distractors.length > 0 ? distractors[dIdx % distractors.length] : '...';
        dIdx++;
        this._setEnemyWordBadge(e, wrong, false);
      }
    }
  }

  _recordLearnedWord(word) {
    if (!word || !word.jp || !word.arti) return;
    if (!this.learnedWords.some((w) => w.arti === word.arti && w.jp === word.jp)) {
      this.learnedWords.unshift({ jp: word.jp, sub: word.sub || '', arti: word.arti });
      if (this.learnedWords.length > 16) this.learnedWords.pop();
    }
  }

  _activateFever() {
    if (this.feverTimer <= 0) {
      this.audio.special();
      this._spawnPopup(this.playerState.x, 3.3, this.playerState.z, 'DEMAM 2×!', '#fde047');
      this._setNotice('MODE DEMAM SAKURA! SKOR 2×!', 2.2);
      this._spawnShockwaveRing(this.playerState.x, this.playerState.z, 7.5, '#fde047', 0.45);
    }
    this.feverTimer = 8.5;
  }

  _spawnPopup(x, y, z, text, colorHex = '#fde047') {
    if (this.popups.length > 14) {
      const old = this.popups.shift();
      this.scene.remove(old.sprite);
      if (old.mat.map) old.mat.map.dispose();
      old.mat.dispose();
    }
    const tex = createPopupTexture(text, colorHex);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.position.set(x, y, z);
    sprite.scale.set(3.2, 0.85, 1);
    sprite.renderOrder = 15;
    this.scene.add(sprite);
    this.popups.push({ sprite, mat, life: 1.05, maxLife: 1.05 });
  }

  // ============================================================
  // Spawning Waves & Progression
  // ============================================================
  _startWave(waveNum) {
    this.wave = waveNum;
    const waveScale = 1 + (waveNum - 1) * 0.14;
    const isBossWave = waveNum % 3 === 0;

    // Heal pickup drop between waves (from wave 2 onward)
    if (waveNum >= 2) {
      this._spawnPickup(randRange(-5, 5), randRange(-5, 5), 'heal');
    }

    if (isBossWave) {
      this.audio.bossGong();
      this._spawnEnemy('boss', 0, -11.5, 1 + (Math.floor(waveNum / 3) - 1) * 0.42);
      // Accompanying minions
      const escortCount = Math.min(4, 1 + Math.floor(waveNum / 3));
      for (let i = 0; i < escortCount; i++) {
        const a = ((i + 0.5) / escortCount) * Math.PI + Math.PI;
        this._spawnEnemy(i % 2 === 0 ? 'oniMage' : 'daruma', Math.cos(a) * 12.5, Math.sin(a) * 12.5, waveScale * 0.85);
      }
      this._setWaveBanner(`GELOMBANG ${waveNum} — BOS MUNCUL!`);
    } else {
      const total = Math.min(13, 4 + Math.round(waveNum * 1.35));
      for (let i = 0; i < total; i++) {
        const a = (i / total) * Math.PI * 2 + Math.random() * 0.3;
        const r = randRange(11.5, 15.8);
        const sx = Math.cos(a) * r;
        const sz = Math.sin(a) * r;

        let type = 'daruma';
        if (waveNum >= 4 && i % 4 === 0) type = 'golem';
        else if (waveNum >= 2 && i % 3 === 1) type = 'oniMage';
        this._spawnEnemy(type, sx, sz, waveScale);
      }
      this._setWaveBanner(`GELOMBANG ${waveNum}`);
    }

    // Always keep arena lively with word badges + a golden scroll!
    if (this.vocabPool.length > 0) {
      if (!this.targetWord) this._pickNextTargetWord(false);
      this._assignWaveWords();
      if (waveNum >= 1) {
        this._spawnPickup(randRange(-8.5, 8.5), randRange(-8.5, 8.5), 'scroll');
      }
    }

    // Trigger Vocab Duel seal challenge in Duel Kosakata mode (wave 2, 3, 5, 6, 8, 9...)
    if (this.mode === 'vocab' && (waveNum === 2 || isBossWave || (waveNum >= 4 && waveNum % 2 === 1))) {
      this._triggerVocabChallenge(isBossWave);
    }
    this._emitHud(true);
  }

  _setWaveBanner(text) {
    this.waveBanner = text;
    this.waveBannerTimer = 2.4;
  }

  _setNotice(text, dur = 1.6) {
    this.noticeText = text;
    this.noticeTimer = dur;
  }

  _triggerVocabChallenge(isBoss) {
    if (typeof this.cb.onVocabChallenge !== 'function') return;
    this.status = 'vocab';
    this.keys.clear();
    this.touchMove.x = 0;
    this.touchMove.y = 0;
    this.cb.onVocabChallenge({ wave: this.wave, isBoss });
    this._emitHud(true);
  }

  resolveVocabChallenge(correct) {
    if (this.status !== 'vocab') return;
    this.status = 'playing';
    this.lastTime = performance.now();
    if (correct) {
      this.vocabCorrect++;
      this.triggerThunderSlash();
    } else {
      this.vocabWrong++;
      this.triggerEnragePenalty();
    }
    this._emitHud(true);
  }

  triggerThunderSlash() {
    this.audio.thunder();
    this.thunderSlashes++;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.85);
    this.playerState.hp = Math.min(PLAYER_MAX_HP, this.playerState.hp + 25);
    this.playerState.spirit = Math.min(PLAYER_MAX_SPIRIT, this.playerState.spirit + 40);
    this.score += 150;
    this._addCombo(3);
    this._setNotice('PETIR SAMURAI! +25 HP & +150 SKOR', 2.4);

    // Clear all enemy fireballs
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p.deflected) {
        this._spawnBurst(p.x, 1.3, p.z, '#38bdf8', 7, 4);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Strike every enemy with golden-cyan lightning
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      this._spawnLightningBolt(e.x, e.z);
      this._damageEnemy(e, e.isBoss ? 155 : 90, 6.5, e.x - this.playerState.x, e.z - this.playerState.z, true);
    }
    this._spawnShockwaveRing(this.playerState.x, this.playerState.z, 14, '#38bdf8', 0.45);
  }

  triggerEnragePenalty() {
    this.audio.hurt();
    this.enrageTimer = 7.0;
    this.playerState.hp = Math.max(1, this.playerState.hp - 12);
    this.damageFlash = 0.6;
    this._setNotice('MUSUH MURKA! -12 HP', 2.2);
    this._spawnBurst(this.playerState.x, 1.3, this.playerState.z, '#ef4444', 12, 4.5);
  }

  // ============================================================
  // Combat Actions (Attack Combo, Dash, Special)
  // ============================================================
  triggerAttack() {
    this.audio.unlock();
    if (this.status !== 'playing') return;
    const p = this.playerState;
    if (p.specialTimer > 0) return;

    if (p.attackTimer > 0.08) {
      this.attackQueued = true;
      this.attackBufferTimer = 0.25;
      return;
    }
    this._executeAttack();
  }

  _executeAttack() {
    const p = this.playerState;
    p.comboStep = p.comboResetTimer > 0 ? (p.comboStep % 3) + 1 : 1;
    const step = p.comboStep;
    p.attackDuration = step === 3 ? 0.34 : step === 2 ? 0.23 : 0.22;
    p.attackTimer = p.attackDuration;
    p.attackHitDone = false;
    p.comboResetTimer = 0.85;
    this.attackQueued = false;

    // Gentle aim-assist toward nearest enemy within 7m
    let best = null;
    let bestDist = 7.0;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    if (best) {
      p.facing = Math.atan2(best.x - p.x, best.z - p.z);
    }

    // Forward lunge momentum
    const lunge = step === 3 ? 11.5 : 6.8;
    p.vx += Math.sin(p.facing) * lunge;
    p.vz += Math.cos(p.facing) * lunge;

    // Slash arc visual
    this.slashMat.color.set(step === 3 ? '#ff9f43' : step === 2 ? '#ffe599' : '#d8f3ff');
    this.slashMat.opacity = 0.95;
    this.slashArc.rotation.set(step === 2 ? 0.35 : step === 3 ? 0.1 : -0.18, 0, step === 2 ? -0.4 : step === 3 ? 0.2 : 0.15);
    this.slashArc.scale.setScalar(step === 3 ? 1.28 : 1.0);

    this.audio.slash(step);
  }

  _resolvePlayerSwing() {
    const p = this.playerState;
    const step = p.comboStep;
    const range = step === 3 ? 4.45 : step === 2 ? 3.85 : 3.65;
    const halfArc = step === 3 ? Math.PI * 0.65 : Math.PI * 0.45;
    const baseDmg = step === 3 ? 38 : step === 2 ? 23 : 18;
    const knock = step === 3 ? 9.5 : 4.2;

    let hitCount = 0;

    // Deflect incoming enemy fireballs inside swing arc!
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      if (pr.deflected) continue;
      const dx = pr.x - p.x;
      const dz = pr.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + 0.55) {
        pr.deflected = true;
        pr.mesh.material = this.deflectedMat;
        // Aim back at nearest enemy or straight forward
        let target = null;
        let td = 999;
        for (const e of this.enemies) {
          const ed = Math.hypot(e.x - pr.x, e.z - pr.z);
          if (ed < td) {
            td = ed;
            target = e;
          }
        }
        const dirAngle = target ? Math.atan2(target.x - pr.x, target.z - pr.z) : p.facing;
        pr.vx = Math.sin(dirAngle) * 23;
        pr.vz = Math.cos(dirAngle) * 23;
        pr.life = 2.6;
        pr.damage = 55;
        this.deflects++;
        this.score += 65;
        p.spirit = Math.min(PLAYER_MAX_SPIRIT, p.spirit + 16);
        this._addCombo(1);
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.05);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
        this.audio.deflect();
        this._setNotice('TANGKIS!', 0.9);
        this._spawnPopup(pr.x, 2.3, pr.z, 'TANGKIS!', '#38bdf8');
        this._spawnBurst(pr.x, 1.3, pr.z, '#38bdf8', 11, 5.5);
      }
    }

    // Strike enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= range + e.radius) {
        const ang = Math.atan2(dx, dz);
        if (angleDiffAbs(p.facing, ang) <= halfArc || dist < 1.8) {
          hitCount++;
          const dmg = Math.round(baseDmg * (1 + Math.min(0.6, this.combo * 0.04)));
          this._damageEnemy(e, dmg, knock, dx, dz, step === 3);
        }
      }
    }

    if (hitCount > 0) {
      p.spirit = Math.min(PLAYER_MAX_SPIRIT, p.spirit + hitCount * (step === 3 ? 10 : 6));
      this.hitstopTimer = Math.max(this.hitstopTimer, step === 3 ? 0.055 : 0.032);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + (step === 3 ? 0.38 : 0.16));
      this.audio.hit(step === 3);
    }
  }

  triggerDash() {
    this.audio.unlock();
    if (this.status !== 'playing') return;
    const p = this.playerState;
    if (p.dashCd > 0 || p.dashTimer > 0) return;

    const mv = this._getMoveVector();
    if (mv.len > 0.1) {
      p.dashDirX = mv.x;
      p.dashDirZ = mv.z;
      p.facing = Math.atan2(mv.x, mv.z);
    } else {
      p.dashDirX = Math.sin(p.facing);
      p.dashDirZ = Math.cos(p.facing);
    }
    p.dashTimer = DASH_DURATION;
    p.dashCd = DASH_COOLDOWN;
    p.invuln = Math.max(p.invuln, DASH_DURATION + 0.1);
    p.attackTimer = 0;
    this.audio.dash();
    this._spawnBurst(p.x, 0.9, p.z, '#bae6fd', 8, 3.8);
  }

  triggerSpecial() {
    this.audio.unlock();
    if (this.status !== 'playing') return;
    const p = this.playerState;
    if (p.spirit < SPECIAL_COST || p.specialTimer > 0) {
      this._setNotice('BUTUH 50% ROH!', 0.9);
      return;
    }

    p.spirit -= SPECIAL_COST;
    p.specialTimer = 0.56;
    p.invuln = Math.max(p.invuln, 0.65);
    p.attackTimer = 0;
    this.stormGroup.visible = true;
    this.audio.special();
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.62);
    this._setNotice('JURUS BADAI SAKURA!', 1.3);
    this._spawnShockwaveRing(p.x, p.z, 6.4, '#ff9ec2', 0.42);
    this._spawnBurst(p.x, 1.3, p.z, '#ffc2d4', 24, 7.5);

    // Reflect nearby projectiles outward
    for (const pr of this.projectiles) {
      if (pr.deflected) continue;
      const dx = pr.x - p.x;
      const dz = pr.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 7.0) {
        pr.deflected = true;
        pr.mesh.material = this.deflectedMat;
        const nx = d > 0.01 ? dx / d : 0;
        const nz = d > 0.01 ? dz / d : 1;
        pr.vx = nx * 24;
        pr.vz = nz * 24;
        pr.damage = 65;
        this.deflects++;
      }
    }

    // Big AoE damage
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d <= 6.3 + e.radius) {
        this._damageEnemy(e, e.isBoss ? 88 : 66, 13.0, dx, dz, true);
      }
    }
  }

  _damageEnemy(e, dmg, knock, dx, dz, heavy) {
    const scoreMult = this.feverTimer > 0 ? 2 : 1;
    const hitDmg = e.isTargetWord ? Math.round(dmg * 1.35) : dmg;
    e.hp -= hitDmg;
    e.flashTimer = 0.14;
    const d = Math.hypot(dx, dz) || 1;
    const resist = e.isBoss ? 0.22 : e.type === 'golem' ? 0.45 : 1.0;
    e.vx += (dx / d) * knock * resist;
    e.vz += (dz / d) * knock * resist;
    this._addCombo(1);
    this._spawnBurst(e.x, e.isBoss ? 2.6 : 1.25, e.z, e.isTargetWord ? '#34d399' : (heavy ? '#ffae2b' : '#ffeaa7'), heavy ? 12 : 6, heavy ? 5.5 : 3.6);

    if (e.hp <= 0) {
      const idx = this.enemies.indexOf(e);
      if (idx !== -1) this.enemies.splice(idx, 1);
      this.scene.remove(e.group);
      if (e.wordSpriteMat && e.wordSpriteMat.map) e.wordSpriteMat.map.dispose();
      if (e.wordSpriteMat) e.wordSpriteMat.dispose();
      this.kills++;

      if (e.isTargetWord && this.targetWord) {
        const matched = this.targetWord;
        const bonus = 180 * scoreMult;
        this.score += bonus;
        this.vocabHits++;
        this.vocabStreak++;
        this.playerState.hp = Math.min(PLAYER_MAX_HP, this.playerState.hp + 10);
        this.playerState.spirit = Math.min(PLAYER_MAX_SPIRIT, this.playerState.spirit + 35);
        this._addCombo(2);
        this._recordLearnedWord(matched);
        this.audio.pickup(true);
        this._spawnShockwaveRing(e.x, e.z, 5.2, '#34d399', 0.42);
        this._spawnBurst(e.x, 1.5, e.z, '#fde047', 18, 6.2);
        this._spawnPopup(e.x, 2.8, e.z, `BENAR! +${bonus}`, '#4ade80');
        this._setNotice(`${matched.jp} = ${matched.arti} (+${bonus})`, 2.0);
        if (typeof this.cb.onWordMatched === 'function') this.cb.onWordMatched(matched);
        if (this.vocabStreak >= 3) this._activateFever();
        this._pickNextTargetWord(true);
      }

      if (e.isBoss) {
        this.bossKills++;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.9);
        this.audio.bossGong();
        this._spawnShockwaveRing(e.x, e.z, 10, '#ffae2b', 0.55);
        this._spawnPickup(e.x, e.z, 'heal');
        this._spawnPickup(e.x + 1.1, e.z, 'spirit');
        this._spawnPickup(e.x - 1.1, e.z, 'scroll');
        this._setNotice(`${e.name.toUpperCase()} DIKALAHKAN!`, 2.6);
      } else {
        const dropRoll = Math.random();
        if (dropRoll < 0.17) this._spawnPickup(e.x, e.z, 'heal');
        else if (dropRoll < 0.34) this._spawnPickup(e.x, e.z, 'spirit');
        else if (dropRoll < 0.46 && this.vocabPool.length > 0) this._spawnPickup(e.x, e.z, 'scroll');
      }
      this.score += (e.scoreVal + Math.min(120, this.combo * 5)) * scoreMult;
      this.playerState.spirit = Math.min(PLAYER_MAX_SPIRIT, this.playerState.spirit + e.spiritVal);
      this._spawnBurst(e.x, e.isBoss ? 2.5 : 1.1, e.z, e.isBoss ? '#ff3b30' : '#f97316', e.isBoss ? 32 : 14, e.isBoss ? 8 : 5);
    }
  }

  _damagePlayer(amount, srcX, srcZ) {
    const p = this.playerState;
    if (p.invuln > 0 || this.status !== 'playing') return;
    p.hp = Math.max(0, p.hp - amount);
    p.invuln = 0.72;
    p.flashTimer = 0.25;
    this.damageFlash = 0.75;
    this.combo = 0;
    this.comboTimer = 0;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
    this.audio.hurt();

    const dx = p.x - srcX;
    const dz = p.z - srcZ;
    const d = Math.hypot(dx, dz) || 1;
    p.vx += (dx / d) * 10;
    p.vz += (dz / d) * 10;
    this._spawnBurst(p.x, 1.2, p.z, '#ef4444', 12, 4.5);

    if (p.hp <= 0) {
      this._endGame('defeat');
    }
  }

  _addCombo(n) {
    this.combo += n;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.comboTimer = 3.6;
    if (this.combo >= 10 && this.feverTimer <= 0) {
      this._activateFever();
    }
  }

  // ============================================================
  // Projectiles, Pickups, VFX Pools
  // ============================================================
  _spawnFireball(x, z, vx, vz, damage = 14) {
    const mesh = new THREE.Mesh(this.projGeo, this.fireballMat);
    mesh.position.set(x, 1.35, z);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      x,
      z,
      vx,
      vz,
      damage,
      deflected: false,
      life: 4.5
    });
  }

  _spawnPickup(x, z, type) {
    const isHeal = type === 'heal';
    const isScroll = type === 'scroll';
    const g = new THREE.Group();
    let orb;
    let labelMat = null;
    if (isScroll) {
      orb = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.88, 12),
        new THREE.MeshStandardMaterial({
          color: '#fef3c7',
          emissive: '#d97706',
          emissiveIntensity: 0.72,
          roughness: 0.3
        })
      );
      body.rotation.z = Math.PI / 2;
      orb.add(body);
      [-0.48, 0.48].forEach((ex) => {
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10), this.goldMat);
        cap.rotation.z = Math.PI / 2;
        cap.position.x = ex;
        orb.add(cap);
      });
      orb.position.y = 0.95;
      g.add(orb);
      labelMat = new THREE.SpriteMaterial({
        map: createWordBadgeTexture('GULUNGAN KATA', 'scroll'),
        transparent: true,
        depthTest: false
      });
      const sp = new THREE.Sprite(labelMat);
      sp.position.y = 1.9;
      sp.scale.set(2.35, 0.6, 1);
      g.add(sp);
    } else {
      orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(isHeal ? 0.42 : 0.36, 1),
        new THREE.MeshStandardMaterial({
          color: isHeal ? '#4ade80' : '#38bdf8',
          emissive: isHeal ? '#16a34a' : '#0284c7',
          emissiveIntensity: 1.4,
          roughness: 0.2
        })
      );
      orb.position.y = 0.85;
      g.add(orb);
    }
    const halo = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({
        color: isScroll ? '#fde047' : isHeal ? '#86efac' : '#7dd3fc',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide
      })
    );
    halo.scale.setScalar(isScroll ? 1.1 : 0.85);
    halo.position.y = 0.08;
    g.add(halo);

    const r = Math.hypot(x, z);
    if (r > PLAYER_MAX_R - 1) {
      x = (x / r) * (PLAYER_MAX_R - 1);
      z = (z / r) * (PLAYER_MAX_R - 1);
    }
    g.position.set(x, 0, z);
    this.scene.add(g);
    this.pickups.push({ type, group: g, orb, labelMat, x, z, life: isScroll ? 18 : 16, phase: Math.random() * 6 });
  }

  _spawnShockwaveRing(x, z, maxRadius, colorHex, duration = 0.42) {
    const mesh = new THREE.Mesh(
      this.ringGeo,
      new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    mesh.position.set(x, 0.14, z);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, maxRadius, life: duration, maxLife: duration });
  }

  _spawnLightningBolt(x, z) {
    const bolt = new THREE.Mesh(
      this.lightningGeo,
      new THREE.MeshBasicMaterial({
        color: '#bae6fd',
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    bolt.position.set(x, 9, z);
    this.scene.add(bolt);
    this.lightningBolts.push({ mesh: bolt, life: 0.34, maxLife: 0.34 });
  }

  _spawnBurst(x, y, z, colorHex, count, speed) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
    mat.userData.refCount = 0;
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 140) break;
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const sp = randRange(speed * 0.35, speed);
      this.scene.add(m);
      mat.userData.refCount += 1;
      this.particles.push({
        mesh: m,
        mat,
        vx: Math.cos(a) * sp,
        vy: randRange(2.4, 6.2),
        vz: Math.sin(a) * sp,
        life: randRange(0.24, 0.48),
        maxLife: 0.48
      });
    }
    if (mat.userData.refCount === 0) mat.dispose();
  }

  _spawnAfterimage(x, z, facing) {
    if (this.afterimages.length > 10) return;
    const mat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.42,
      depthWrite: false
    });
    const m = new THREE.Mesh(this.afterimageGeo, mat);
    m.position.set(x, 0.95, z);
    m.rotation.y = facing;
    this.scene.add(m);
    this.afterimages.push({ mesh: m, mat, life: 0.24 });
  }

  // ============================================================
  // Public Lifecycle Controls
  // ============================================================
  startGame(mode = 'adventure') {
    this.audio.unlock();
    this.mode = mode === 'vocab' ? 'vocab' : 'adventure';
    this._clearEntities();

    this.status = 'playing';
    this.score = 0;
    this.wave = 1;
    this.kills = 0;
    this.bossKills = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.deflects = 0;
    this.thunderSlashes = 0;
    this.vocabCorrect = 0;
    this.vocabWrong = 0;
    this.runTime = 0;
    this.damageFlash = 0;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.enrageTimer = 0;
    this.pendingWaveStart = false;
    this.waveDelayTimer = 0;
    this.noticeTimer = 0;
    this.noticeText = '';
    this.vocabHits = 0;
    this.vocabStreak = 0;
    this.learnedWords = [];
    this.feverTimer = 0;
    this.scrollSpawnTimer = 6.5;
    this._loadVocabPool();
    this.targetWord = null;
    this.keys.clear();
    this.touchMove.x = 0;
    this.touchMove.y = 0;

    const p = this.playerState;
    p.x = 0;
    p.z = 7.5;
    p.vx = 0;
    p.vz = 0;
    p.facing = Math.PI;
    p.hp = PLAYER_MAX_HP;
    p.spirit = 50; // Start ready to try Jurus Badai Sakura!
    p.invuln = 0.8;
    p.dashTimer = 0;
    p.dashCd = 0;
    p.attackTimer = 0;
    p.comboStep = 0;
    p.comboResetTimer = 0;
    p.specialTimer = 0;
    p.flashTimer = 0;
    this.stormGroup.visible = false;
    if (this.feverRing) this.feverRing.visible = false;
    this.slashMat.opacity = 0;

    this._startWave(1);
    this.lastTime = performance.now();
    this._emitHud(true);
  }

  togglePause() {
    if (this.status === 'playing') {
      this.status = 'paused';
      this.keys.clear();
      if (this.cb.onPauseChange) this.cb.onPauseChange(true);
      this._emitHud(true);
    } else if (this.status === 'paused') {
      this.status = 'playing';
      this.lastTime = performance.now();
      if (this.cb.onPauseChange) this.cb.onPauseChange(false);
      this._emitHud(true);
    }
  }

  pause() {
    if (this.status === 'playing') {
      this.status = 'paused';
      this.keys.clear();
      if (this.cb.onPauseChange) this.cb.onPauseChange(true);
      this._emitHud(true);
    }
  }

  setTouchMove(x, y) {
    this.touchMove.x = clamp(x, -1, 1);
    this.touchMove.y = clamp(y, -1, 1);
  }

  setMuted(m) {
    this.audio.muted = !!m;
  }

  _endGame(reason = 'defeat') {
    this.status = 'gameover';
    this.audio.bossGong();
    this.keys.clear();
    this.touchMove.x = 0;
    this.touchMove.y = 0;
    if (typeof this.cb.onRunEnd === 'function') {
      this.cb.onRunEnd({
        score: this.score,
        wave: this.wave,
        kills: this.kills,
        bossKills: this.bossKills,
        maxCombo: this.maxCombo,
        deflects: this.deflects,
        thunderSlashes: this.thunderSlashes,
        vocabCorrect: this.vocabCorrect,
        vocabWrong: this.vocabWrong,
        vocabHits: this.vocabHits,
        learnedWords: this.learnedWords.slice(0, 12),
        durationSec: Math.round(this.runTime),
        mode: this.mode,
        reason
      });
    }
    this._emitHud(true);
  }

  _clearEntities() {
    this.enemies.forEach((e) => {
      this.scene.remove(e.group);
      if (e.wordSpriteMat && e.wordSpriteMat.map) e.wordSpriteMat.map.dispose();
      if (e.wordSpriteMat) e.wordSpriteMat.dispose();
    });
    this.enemies = [];
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.pickups.forEach((pk) => {
      this.scene.remove(pk.group);
      if (pk.labelMat && pk.labelMat.map) pk.labelMat.map.dispose();
      if (pk.labelMat) pk.labelMat.dispose();
    });
    this.pickups = [];
    this.shockwaves.forEach((s) => {
      this.scene.remove(s.mesh);
      if (s.mesh && s.mesh.material) s.mesh.material.dispose();
    });
    this.shockwaves = [];
    this.particles.forEach((pt) => {
      this.scene.remove(pt.mesh);
      if (pt.mat) {
        pt.mat.userData.refCount = (pt.mat.userData.refCount || 1) - 1;
        if (pt.mat.userData.refCount <= 0) pt.mat.dispose();
      }
    });
    this.particles = [];
    this.afterimages.forEach((af) => {
      this.scene.remove(af.mesh);
      if (af.mat) af.mat.dispose();
    });
    this.afterimages = [];
    this.lightningBolts.forEach((lb) => {
      this.scene.remove(lb.mesh);
      if (lb.mesh && lb.mesh.material) lb.mesh.material.dispose();
    });
    this.lightningBolts = [];
    this.popups.forEach((pp) => {
      this.scene.remove(pp.sprite);
      if (pp.mat.map) pp.mat.map.dispose();
      pp.mat.dispose();
    });
    this.popups = [];
  }

  // ============================================================
  // Input Events
  // ============================================================
  _getMoveVector() {
    let x = this.touchMove.x;
    let z = this.touchMove.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    return { x, z, len: Math.min(1, len) };
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        if (this.status === 'playing' || this.status === 'paused') e.preventDefault();
      }
      if (e.repeat) return;
      this.keys.add(e.code);

      if (this.status === 'playing') {
        if (e.code === 'Space' || e.code === 'KeyJ') this.triggerAttack();
        else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK') this.triggerDash();
        else if (e.code === 'KeyL' || e.code === 'KeyE') this.triggerSpecial();
        else if (e.code === 'KeyP' || e.code === 'Escape') this.togglePause();
      } else if (this.status === 'paused') {
        if (e.code === 'KeyP' || e.code === 'Escape') this.togglePause();
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onPointerDown = (e) => {
      if (this.status !== 'playing') return;
      if (e.target !== this.renderer.domElement) return;
      this.audio.unlock();
      if (e.button === 2) {
        e.preventDefault();
        this.triggerSpecial();
      } else if (e.button === 0) {
        this.triggerAttack();
      }
    };

    this._onContextMenu = (e) => {
      if (e.target === this.renderer.domElement) e.preventDefault();
    };

    this._onResize = () => {
      if (this.disposed || !this.container || !this.renderer || this.contextLost) return;
      const w = Math.max(320, this.container.clientWidth || 800);
      const h = Math.max(240, this.container.clientHeight || 480);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h, false);
    };

    this._onContextLost = (e) => {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      this.contextLost = true;
      this.keys.clear();
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      if (this.pendingTimer) {
        clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
      }
      if (typeof this.cb.onContextStatus === 'function') {
        this.cb.onContextStatus(true);
      }
    };
    this._onContextRestored = () => {
      if (this.disposed) return;
      this.contextLost = false;
      this.renderErrorCount = 0;
      this._buildEnvironmentMap();
      this._onResize();
      this.lastTime = performance.now();
      if (typeof this.cb.onContextStatus === 'function') {
        this.cb.onContextStatus(false);
      }
      this._scheduleFrame();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    this.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
    this.renderer.domElement.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('resize', this._onResize);
    this.renderer.domElement.addEventListener('webglcontextlost', this._onContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this._onContextRestored, false);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this._onResize());
      this.resizeObs.observe(this.container);
    }
  }

  // ============================================================
  // Simulation Loop
  // ============================================================
  _scheduleFrame() {
    if (this.disposed || this.contextLost) return;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      this._tick();
    });
  }

  _afterDrawSoftwarePause() {
    if (this.disposed || this.contextLost) return;
    try {
      const gl = this.renderer && this.renderer.getContext ? this.renderer.getContext() : null;
      if (gl && !gl.isContextLost() && typeof gl.fenceSync === 'function' && typeof gl.getSyncParameter === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          let polls = 0;
          const poll = () => {
            if (this.disposed || this.contextLost || gl.isContextLost()) {
              try { gl.deleteSync(sync); } catch (_) {}
              return;
            }
            polls++;
            let status = gl.SIGNALED;
            try {
              status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
            } catch (_) {
              status = gl.SIGNALED;
            }
            if (status === gl.UNSIGNALED && polls < 25) {
              this.pendingTimer = setTimeout(poll, 8);
            } else {
              try { gl.deleteSync(sync); } catch (_) {}
              this.pendingTimer = setTimeout(() => this._scheduleFrame(), 80);
            }
          };
          this.pendingTimer = setTimeout(poll, 8);
          return;
        }
      }
    } catch (_) {}
    this.pendingTimer = setTimeout(() => this._scheduleFrame(), 85);
  }

  _tick() {
    if (this.disposed || this.contextLost) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0), 0.05);

    this.ambientTime += dt;
    this._updatePetals(dt);

    if (this.status === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      } else {
        this._updateGameplay(dt);
      }
      this._updateVfx(dt);
    } else if (this.status === 'idle') {
      // Gentle scenic turntable orbit around our samurai hero
      const t = this.ambientTime * 0.24;
      this.camera.position.set(Math.sin(t) * 18.5, 9.8 + Math.sin(t * 0.7) * 0.6, Math.cos(t) * 18.5);
      this.camera.lookAt(0, 2.2, 0);
      this.scarfSeg1.rotation.x = Math.sin(this.ambientTime * 3.5) * 0.16;
      this.scarfSeg2.rotation.x = Math.sin(this.ambientTime * 3.5 - 0.8) * 0.24;
      this.playerGroup.rotation.y = Math.PI;
    }

    const gl = this.renderer && this.renderer.getContext ? this.renderer.getContext() : null;
    if (gl && !gl.isContextLost()) {
      try {
        this.renderer.render(this.scene, this.camera);
        this.renderErrorCount = 0;
      } catch (_err) {
        this.renderErrorCount = (this.renderErrorCount || 0) + 1;
        if (this.renderErrorCount >= 3) {
          this.contextLost = true;
          if (typeof this.cb.onContextStatus === 'function') {
            this.cb.onContextStatus(true);
          }
          return;
        }
      }
    } else if (!this.contextLost) {
      this.contextLost = true;
      if (typeof this.cb.onContextStatus === 'function') {
        this.cb.onContextStatus(true);
      }
      return;
    }

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.09) {
      this.hudEmitTimer = 0;
      this._emitHud(false);
    }

    if (this.isSoftwareGl) {
      this._afterDrawSoftwarePause();
    } else {
      this._scheduleFrame();
    }
  }

  _updatePetals(dt) {
    for (let i = 0; i < this.petalCount; i++) {
      const pd = this.petalData[i];
      pd.y -= pd.sy * dt;
      pd.x += Math.sin(this.ambientTime * 0.8 + pd.phase) * 0.9 * dt + pd.sx * 0.55 * dt;
      pd.z += Math.cos(this.ambientTime * 0.65 + pd.phase) * 0.7 * dt;
      if (pd.y < 0.2 || pd.x > 26 || pd.z > 26 || pd.z < -26) {
        pd.y = randRange(11, 17);
        pd.x = randRange(-24, 18);
        pd.z = randRange(-24, 24);
      }
      _dummyObj.position.set(pd.x, pd.y, pd.z);
      _dummyObj.rotation.set(
        this.ambientTime * pd.rotSpeed + pd.phase,
        this.ambientTime * 0.8 + pd.phase,
        Math.sin(this.ambientTime + pd.phase)
      );
      _dummyObj.scale.setScalar(pd.scale);
      _dummyObj.updateMatrix();
      this.petalMesh.setMatrixAt(i, _dummyObj.matrix);
    }
    this.petalMesh.instanceMatrix.needsUpdate = true;
  }

  _updateGameplay(dt) {
    this.runTime += dt;
    if (this.waveBannerTimer > 0) this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);
    if (this.noticeTimer > 0) this.noticeTimer = Math.max(0, this.noticeTimer - dt);
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 2.1);
    if (this.shakeTrauma > 0) this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
    if (this.enrageTimer > 0) this.enrageTimer = Math.max(0, this.enrageTimer - dt);
    if (this.feverTimer > 0) this.feverTimer = Math.max(0, this.feverTimer - dt);
    if (this.feverRing) {
      this.feverRing.visible = this.feverTimer > 0;
      if (this.feverRing.visible) {
        this.feverRing.rotation.z += dt * 4.2;
        const pulse = 1.0 + Math.sin(this.ambientTime * 10) * 0.14;
        this.feverRing.scale.set(pulse, pulse, 1);
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // Periodic golden Gulungan Kata scroll spawns to keep the courtyard lively
    if (this.vocabPool.length > 0 && this.pickups.length < 4) {
      this.scrollSpawnTimer -= dt;
      if (this.scrollSpawnTimer <= 0) {
        this.scrollSpawnTimer = randRange(9.5, 13.5);
        this._spawnPickup(randRange(-11, 11), randRange(-11, 11), 'scroll');
      }
    }

    // Update player
    this._updatePlayer(dt);

    // Update enemies
    this._updateEnemies(dt);

    // Update projectiles
    this._updateProjectiles(dt);

    // Update pickups
    this._updatePickups(dt);

    // Wave clear progression
    if (this.enemies.length === 0) {
      if (!this.pendingWaveStart) {
        this.pendingWaveStart = true;
        this.waveDelayTimer = 1.65;
        this.audio.waveClear();
        this.score += 120 + this.wave * 35;
        this.playerState.hp = Math.min(PLAYER_MAX_HP, this.playerState.hp + 15);
        this._setWaveBanner(`GELOMBANG ${this.wave} SELESAI! +15 HP`);
      } else {
        this.waveDelayTimer -= dt;
        if (this.waveDelayTimer <= 0) {
          this.pendingWaveStart = false;
          this._startWave(this.wave + 1);
        }
      }
    }

    // Smooth action-adventure follow camera with impact shake
    const p = this.playerState;
    const shake = this.shakeTrauma * this.shakeTrauma * 0.68;
    const sx = (Math.random() * 2 - 1) * shake;
    const sy = (Math.random() * 2 - 1) * shake * 0.6;
    _camTarget.set(p.x * 0.72 + sx, 11.8 + sy, p.z * 0.72 + 13.8);
    this.camera.position.lerp(_camTarget, clamp(dt * 6.5, 0, 1));
    _camLook.set(p.x * 0.85, 1.35, p.z * 0.85 - 1.1);
    _camLookCur.lerp(_camLook, clamp(dt * 8.0, 0, 1));
    this.camera.lookAt(_camLookCur);
  }

  _updatePlayer(dt) {
    const p = this.playerState;
    if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - dt);
    if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.flashTimer > 0) p.flashTimer = Math.max(0, p.flashTimer - dt);
    if (p.comboResetTimer > 0) p.comboResetTimer = Math.max(0, p.comboResetTimer - dt);

    // Passive slow spirit regen
    p.spirit = Math.min(PLAYER_MAX_SPIRIT, p.spirit + dt * 2.2);

    if (this.attackBufferTimer > 0) {
      this.attackBufferTimer -= dt;
      if (this.attackBufferTimer <= 0) this.attackQueued = false;
    }

    const mv = this._getMoveVector();

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      p.x += p.dashDirX * 21.5 * dt;
      p.z += p.dashDirZ * 21.5 * dt;
      if (Math.random() < 0.72) this._spawnAfterimage(p.x, p.z, p.facing);
    } else {
      const moveSpeed = p.attackTimer > 0 ? 4.2 : 8.6;
      const targetVx = mv.x * moveSpeed;
      const targetVz = mv.z * moveSpeed;
      p.vx = THREE.MathUtils.lerp(p.vx, targetVx, clamp(dt * 12, 0, 1));
      p.vz = THREE.MathUtils.lerp(p.vz, targetVz, clamp(dt * 12, 0, 1));
      p.x += p.vx * dt;
      p.z += p.vz * dt;

      if (mv.len > 0.1 && p.attackTimer <= 0) {
        const targetAng = Math.atan2(mv.x, mv.z);
        p.facing = lerpAngle(p.facing, targetAng, dt * 16);
      }
    }

    // Clamp to courtyard arena circle
    const r = Math.hypot(p.x, p.z);
    if (r > PLAYER_MAX_R) {
      p.x = (p.x / r) * PLAYER_MAX_R;
      p.z = (p.z / r) * PLAYER_MAX_R;
    }

    // Attack swing animation & hit resolution
    if (p.attackTimer > 0) {
      p.attackTimer -= dt;
      const prog = 1 - Math.max(0, p.attackTimer) / Math.max(0.01, p.attackDuration);
      if (!p.attackHitDone && prog >= 0.28) {
        p.attackHitDone = true;
        this._resolvePlayerSwing();
      }
      const dir = p.comboStep === 2 ? -1 : 1;
      this.swordPivot.rotation.y = dir * THREE.MathUtils.lerp(-1.45, 1.55, prog);
      this.slashMat.opacity = Math.max(0, (1 - prog) * 0.92);
      this.slashArc.rotation.y = dir * THREE.MathUtils.lerp(-0.45, 0.55, prog);

      if (p.attackTimer <= 0 && this.attackQueued) {
        this._executeAttack();
      }
    } else {
      this.swordPivot.rotation.y = THREE.MathUtils.lerp(this.swordPivot.rotation.y, -0.35, dt * 12);
      this.slashMat.opacity = Math.max(0, this.slashMat.opacity - dt * 5);
    }

    // Special Sakura Storm animation
    if (p.specialTimer > 0) {
      p.specialTimer -= dt;
      this.stormGroup.rotation.y += dt * 18;
      this.playerTorso.rotation.y += dt * 19;
      if (p.specialTimer <= 0) {
        this.stormGroup.visible = false;
        this.playerTorso.rotation.y = 0;
      }
    } else {
      this.playerTorso.rotation.y = 0;
    }

    // Walk animation
    const spd = Math.hypot(p.vx, p.vz);
    if (spd > 0.6) {
      p.walkPhase += dt * spd * 1.45;
      this.legL.rotation.x = Math.sin(p.walkPhase) * 0.65;
      this.legR.rotation.x = -Math.sin(p.walkPhase) * 0.65;
      this.playerTorso.position.y = 0.85 + Math.abs(Math.sin(p.walkPhase)) * 0.09;
      this.playerTorso.rotation.x = 0.14;
    } else {
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0, dt * 10);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0, dt * 10);
      this.playerTorso.position.y = 0.85 + Math.sin(this.ambientTime * 3.0) * 0.03;
      this.playerTorso.rotation.x = THREE.MathUtils.lerp(this.playerTorso.rotation.x, 0, dt * 10);
    }

    // Flowing scarf motion
    const wind = 1 + spd * 0.35;
    this.scarfSeg1.rotation.x = 0.25 + Math.sin(this.ambientTime * 7.5) * 0.18 * wind;
    this.scarfSeg2.rotation.x = 0.18 + Math.sin(this.ambientTime * 7.5 - 0.9) * 0.28 * wind;

    // Damage flash blink
    this.playerGroup.visible = !(p.invuln > 0.1 && p.dashTimer <= 0 && p.specialTimer <= 0 && Math.floor(this.ambientTime * 20) % 2 === 0);
    this.playerGroup.position.set(p.x, 0, p.z);
    this.playerGroup.rotation.y = p.facing;
  }

  _updateEnemies(dt) {
    const p = this.playerState;
    const speedMult = this.enrageTimer > 0 ? 1.28 : 1.0;

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.bobPhase += dt * 4.2;

      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const dirX = dx / dist;
      const dirZ = dz / dist;

      // Enrage Boss below 50% HP
      if (e.isBoss && !e.enraged && e.hp <= e.maxHp * 0.5) {
        e.enraged = true;
        e.speed *= 1.26;
        this.audio.bossGong();
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.7);
        this._spawnShockwaveRing(e.x, e.z, 9.5, '#ef4444', 0.55);
        this._setNotice(`${e.name.toUpperCase()} MURKA!`, 2.2);
      }

      // Flash feedback on hit
      if (e.flashTimer > 0) {
        e.flashTimer = Math.max(0, e.flashTimer - dt);
        e.bodyMat.emissive.set('#ffffff');
        e.bodyMat.emissiveIntensity = 0.75;
      } else if (e.state === 'telegraph') {
        e.bodyMat.emissive.set('#ff6a00');
        e.bodyMat.emissiveIntensity = 0.45 + Math.sin(this.ambientTime * 28) * 0.35;
      } else if (e.enraged) {
        e.bodyMat.emissive.set('#b91c1c');
        e.bodyMat.emissiveIntensity = 0.42 + Math.sin(this.ambientTime * 10) * 0.2;
      } else {
        e.bodyMat.emissiveIntensity = 0;
      }

      // Update attack AI state machine
      if (e.state === 'chase') {
        e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), dt * 7);
        e.attackCooldown -= dt;

        let desiredMove = 1;
        if (e.type === 'oniMage') {
          if (dist < 7.2) desiredMove = -0.55;
          else if (dist < 11.8) desiredMove = 0.1;
        }
        e.vx = THREE.MathUtils.lerp(e.vx, dirX * e.speed * speedMult * desiredMove, dt * 6);
        e.vz = THREE.MathUtils.lerp(e.vz, dirZ * e.speed * speedMult * desiredMove, dt * 6);

        // Decide when to telegraph an attack
        if (e.type === 'daruma' && dist < 3.6 && e.attackCooldown <= 0) {
          e.state = 'telegraph';
          e.attackType = 'lunge';
          e.stateTimer = 0.42;
        } else if (e.type === 'oniMage' && dist < 16.5 && e.attackCooldown <= 0) {
          e.state = 'telegraph';
          e.attackType = 'fireball';
          e.stateTimer = 0.62;
        } else if (e.type === 'golem' && dist < 4.8 && e.attackCooldown <= 0) {
          e.state = 'telegraph';
          e.attackType = 'shockwave';
          e.stateTimer = 0.85;
          if (e.telegraphRing && e.telegraphFill) {
            e.telegraphRing.visible = true;
            e.telegraphFill.visible = true;
            e.telegraphRing.scale.setScalar(e.slamRadius);
            e.telegraphFill.scale.setScalar(0.1);
          }
        } else if (e.isBoss && e.attackCooldown <= 0) {
          e.state = 'telegraph';
          const roll = Math.random();
          if (dist < 6.4 && roll < 0.45) {
            e.attackType = 'shockwave';
            e.stateTimer = e.enraged ? 0.68 : 0.88;
            if (e.telegraphRing && e.telegraphFill) {
              e.telegraphRing.visible = true;
              e.telegraphFill.visible = true;
              e.telegraphRing.scale.setScalar(e.slamRadius);
              e.telegraphFill.scale.setScalar(0.1);
            }
          } else if (roll < 0.78) {
            e.attackType = 'barrage';
            e.stateTimer = e.enraged ? 0.55 : 0.7;
          } else {
            e.attackType = 'lunge';
            e.stateTimer = 0.52;
          }
        }
      } else if (e.state === 'telegraph') {
        e.vx *= 0.84;
        e.vz *= 0.84;
        e.facing = lerpAngle(e.facing, Math.atan2(dx, dz), dt * 5);
        e.stateTimer -= dt;

        if (e.attackType === 'shockwave' && e.telegraphFill) {
          const total = e.isBoss ? (e.enraged ? 0.68 : 0.88) : 0.85;
          const prog = clamp(1 - e.stateTimer / total, 0.08, 1);
          e.telegraphFill.scale.setScalar(e.slamRadius * prog);
        }

        if (e.stateTimer <= 0) {
          if (e.telegraphRing) e.telegraphRing.visible = false;
          if (e.telegraphFill) e.telegraphFill.visible = false;

          if (e.attackType === 'lunge') {
            const spd = e.isBoss ? 18.5 : 14.2;
            e.vx = Math.sin(e.facing) * spd;
            e.vz = Math.cos(e.facing) * spd;
            e.state = 'attack';
            e.stateTimer = 0.28;
          } else if (e.attackType === 'fireball') {
            const fspd = 11.5 + Math.min(3.5, this.wave * 0.3);
            this._spawnFireball(e.x, e.z, Math.sin(e.facing) * fspd, Math.cos(e.facing) * fspd, e.damage);
            e.state = 'recover';
            e.stateTimer = 0.5;
            e.attackCooldown = Math.max(1.5, 2.5 - this.wave * 0.08);
          } else if (e.attackType === 'barrage') {
            const count = e.enraged ? 8 : 5;
            const spread = e.enraged ? Math.PI * 2 : Math.PI * 0.9;
            const fspd = e.enraged ? 12.6 : 10.8;
            for (let b = 0; b < count; b++) {
              const ang = e.facing - spread / 2 + (count === 1 ? 0 : (b / (count - 1)) * spread);
              this._spawnFireball(e.x, e.z, Math.sin(ang) * fspd, Math.cos(ang) * fspd, 16);
            }
            this.audio.shockwave();
            e.state = 'recover';
            e.stateTimer = 0.58;
            e.attackCooldown = e.enraged ? 1.85 : 2.55;
          } else if (e.attackType === 'shockwave') {
            this.audio.shockwave();
            this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.52);
            this._spawnShockwaveRing(e.x, e.z, e.slamRadius, '#ef4444', 0.44);
            if (dist <= e.slamRadius) {
              this._damagePlayer(e.damage, e.x, e.z);
            }
            e.state = 'recover';
            e.stateTimer = 0.65;
            e.attackCooldown = e.isBoss ? (e.enraged ? 2.1 : 2.9) : 3.3;
          }
        }
      } else if (e.state === 'attack') {
        e.stateTimer -= dt;
        if (dist <= e.radius + 0.95) {
          this._damagePlayer(e.damage, e.x, e.z);
        }
        if (e.stateTimer <= 0) {
          e.state = 'recover';
          e.stateTimer = 0.35;
          e.attackCooldown = e.isBoss ? 1.65 : 1.95;
        }
      } else if (e.state === 'recover') {
        e.vx *= 0.85;
        e.vz *= 0.85;
        e.stateTimer -= dt;
        if (e.stateTimer <= 0) e.state = 'chase';
      }

      // Soft separation between enemies so packs look readable
      for (let j = i + 1; j < this.enemies.length; j++) {
        const o = this.enemies[j];
        const sdx = e.x - o.x;
        const sdz = e.z - o.z;
        const sd = Math.hypot(sdx, sdz);
        const minD = e.radius + o.radius + 0.35;
        if (sd > 0.001 && sd < minD) {
          const push = (minD - sd) * 3.8 * dt;
          const nx = sdx / sd;
          const nz = sdz / sd;
          e.x += nx * push;
          e.z += nz * push;
          o.x -= nx * push;
          o.z -= nz * push;
        }
      }

      e.x += e.vx * dt;
      e.z += e.vz * dt;
      const rad = Math.hypot(e.x, e.z);
      if (rad > ENEMY_MAX_R) {
        e.x = (e.x / rad) * ENEMY_MAX_R;
        e.z = (e.z / rad) * ENEMY_MAX_R;
      }

      // Contact damage check
      const pDist = Math.hypot(p.x - e.x, p.z - e.z);
      if (pDist < e.radius + 0.55) {
        this._damagePlayer(Math.max(8, Math.round(e.damage * 0.75)), e.x, e.z);
      }

      e.group.position.set(e.x, e.type === 'daruma' ? Math.abs(Math.sin(e.bobPhase)) * 0.16 : 0, e.z);
      e.group.rotation.y = e.facing;

      // Update world HP bar billboard
      if (e.hpBar) {
        const show = e.hp < e.maxHp;
        e.hpBar.wrap.visible = show;
        if (show) {
          e.hpBar.wrap.quaternion.copy(this.camera.quaternion);
          const ratio = clamp(e.hp / e.maxHp, 0.01, 1);
          e.hpBar.fill.scale.x = ratio;
          e.hpBar.fill.position.x = -0.71 * (1 - ratio);
        }
      }
    }
  }

  _updateProjectiles(dt) {
    const p = this.playerState;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;
      pr.mesh.position.set(pr.x, 1.35 + Math.sin(this.ambientTime * 12 + i) * 0.08, pr.z);

      let remove = pr.life <= 0 || Math.hypot(pr.x, pr.z) > ARENA_RADIUS + 2;

      if (!remove && pr.deflected) {
        // Hit enemies!
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (Math.hypot(e.x - pr.x, e.z - pr.z) <= e.radius + 0.55) {
            this._damageEnemy(e, pr.damage, 8, pr.vx, pr.vz, true);
            this.audio.hit(true);
            remove = true;
            break;
          }
        }
      } else if (!remove) {
        if (Math.hypot(p.x - pr.x, p.z - pr.z) <= 0.92) {
          this._damagePlayer(pr.damage, pr.x, pr.z);
          this._spawnBurst(pr.x, 1.25, pr.z, '#ff6b1a', 9, 4);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  _updatePickups(dt) {
    const p = this.playerState;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.life -= dt;
      pk.orb.rotation.y += dt * 2.8;
      pk.orb.position.y = 0.85 + Math.sin(this.ambientTime * 4 + pk.phase) * 0.2;

      const d = Math.hypot(p.x - pk.x, p.z - pk.z);
      if (d < 2.9) {
        // Gentle magnetic pull
        pk.x += ((p.x - pk.x) / Math.max(0.1, d)) * 6.5 * dt;
        pk.z += ((p.z - pk.z) / Math.max(0.1, d)) * 6.5 * dt;
        pk.group.position.set(pk.x, 0, pk.z);
      }
      if (d < 1.25) {
        if (pk.type === 'scroll') {
          const mult = this.feverTimer > 0 ? 2 : 1;
          const pts = 90 * mult;
          this.score += pts;
          p.spirit = Math.min(PLAYER_MAX_SPIRIT, p.spirit + 25);
          this._addCombo(1);
          const pick = this.vocabPool.length > 0
            ? this.vocabPool[Math.floor(Math.random() * this.vocabPool.length)]
            : null;
          if (pick) {
            this._recordLearnedWord(pick);
            this._setNotice(`KATA: ${pick.jp} = ${pick.arti} (+${pts})`, 2.4);
            this._spawnPopup(pk.x, 2.3, pk.z, `${pick.jp}=${pick.arti}`, '#fde047');
            if (typeof this.cb.onWordMatched === 'function') this.cb.onWordMatched(pick);
          } else {
            this._setNotice(`GULUNGAN +${pts}`, 1.2);
          }
          this.audio.pickup(true);
          this._spawnBurst(pk.x, 1.0, pk.z, '#fde047', 16, 5.5);
        } else if (pk.type === 'heal') {
          p.hp = Math.min(PLAYER_MAX_HP, p.hp + 24);
          this._setNotice('+24 HP', 0.9);
          this._spawnPopup(pk.x, 2.0, pk.z, '+24 HP', '#4ade80');
          this.audio.pickup(true);
          this._spawnBurst(pk.x, 0.9, pk.z, '#4ade80', 10, 4);
        } else {
          p.spirit = Math.min(PLAYER_MAX_SPIRIT, p.spirit + 35);
          this._setNotice('+35% ROH', 0.9);
          this._spawnPopup(pk.x, 2.0, pk.z, '+35% ROH', '#38bdf8');
          this.audio.pickup(false);
          this._spawnBurst(pk.x, 0.9, pk.z, '#38bdf8', 10, 4);
        }
        if (pk.labelMat && pk.labelMat.map) pk.labelMat.map.dispose();
        if (pk.labelMat) pk.labelMat.dispose();
        this.scene.remove(pk.group);
        this.pickups.splice(i, 1);
      } else if (pk.life <= 0) {
        if (pk.labelMat && pk.labelMat.map) pk.labelMat.map.dispose();
        if (pk.labelMat) pk.labelMat.dispose();
        this.scene.remove(pk.group);
        this.pickups.splice(i, 1);
      }
    }
  }

  _updateVfx(dt) {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      const prog = 1 - Math.max(0, s.life) / s.maxLife;
      s.mesh.scale.setScalar(0.5 + prog * s.maxRadius);
      s.mesh.material.opacity = (1 - prog) * 0.88;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        s.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      const b = this.lightningBolts[i];
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / b.maxLife);
      b.mesh.scale.x = b.mesh.scale.z = 0.6 + (1 - b.life / b.maxLife) * 1.4;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        b.mesh.material.dispose();
        this.lightningBolts.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vy -= GRAVITY * 0.55 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += dt * 7;
      pt.mesh.rotation.y += dt * 6;
      pt.mesh.scale.setScalar(Math.max(0.01, pt.life / pt.maxLife));
      if (pt.life <= 0 || pt.mesh.position.y < 0.05) {
        this.scene.remove(pt.mesh);
        if (pt.mat) {
          pt.mat.userData.refCount = (pt.mat.userData.refCount || 1) - 1;
          if (pt.mat.userData.refCount <= 0) pt.mat.dispose();
        }
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const af = this.afterimages[i];
      af.life -= dt;
      af.mat.opacity = Math.max(0, (af.life / 0.24) * 0.42);
      if (af.life <= 0) {
        this.scene.remove(af.mesh);
        af.mat.dispose();
        this.afterimages.splice(i, 1);
      }
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pp = this.popups[i];
      pp.life -= dt;
      pp.sprite.position.y += dt * 1.95;
      pp.mat.opacity = Math.max(0, pp.life / pp.maxLife);
      if (pp.life <= 0) {
        this.scene.remove(pp.sprite);
        if (pp.mat.map) pp.mat.map.dispose();
        pp.mat.dispose();
        this.popups.splice(i, 1);
      }
    }
  }

  _emitHud(force) {
    if (typeof this.cb.onHud !== 'function') return;
    if (!force && this.disposed) return;
    const bossEnemy = this.enemies.find((e) => e.isBoss);
    const p = this.playerState;
    this.cb.onHud({
      status: this.status,
      mode: this.mode,
      score: this.score,
      wave: this.wave,
      kills: this.kills,
      bossKills: this.bossKills,
      enemiesLeft: this.enemies.length,
      hp: Math.round(p.hp),
      maxHp: PLAYER_MAX_HP,
      spirit: Math.round(p.spirit),
      maxSpirit: PLAYER_MAX_SPIRIT,
      combo: this.combo,
      dashReady: p.dashCd <= 0,
      dashRatio: clamp(1 - p.dashCd / DASH_COOLDOWN, 0, 1),
      specialReady: p.spirit >= SPECIAL_COST,
      waveBanner: this.waveBannerTimer > 0 ? this.waveBanner : '',
      notice: this.noticeTimer > 0 ? this.noticeText : '',
      damageFlash: this.damageFlash,
      targetWord: this.targetWord,
      vocabHits: this.vocabHits,
      vocabStreak: this.vocabStreak,
      feverActive: this.feverTimer > 0,
      feverTimer: Math.max(0, Math.ceil(this.feverTimer)),
      boss: bossEnemy
        ? {
            name: bossEnemy.name,
            hp: Math.max(0, Math.round(bossEnemy.hp)),
            maxHp: bossEnemy.maxHp,
            enraged: bossEnemy.enraged
          }
        : null
    });
  }

  // ============================================================
  // Clean Disposal
  // ============================================================
  dispose() {
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }

    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
    if (this.resizeObs) {
      this.resizeObs.disconnect();
      this.resizeObs = null;
    }

    if (this.renderer && this.renderer.domElement) {
      this.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
      this.renderer.domElement.removeEventListener('contextmenu', this._onContextMenu);
      this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this._onContextRestored);
    }

    this._clearEntities();
    this.audio.dispose();

    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTexs = new Set();
    const disposeTex = (t) => {
      if (t && !disposedTexs.has(t) && typeof t.dispose === 'function') {
        disposedTexs.add(t);
        try { t.dispose(); } catch (_) {}
      }
    };
    const disposeMat = (m) => {
      if (!m || disposedMats.has(m)) return;
      disposedMats.add(m);
      ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'aoMap', 'envMap'].forEach((k) => {
        if (m[k]) disposeTex(m[k]);
      });
      try { m.dispose(); } catch (_) {}
    };
    const disposeGeo = (g) => {
      if (g && !disposedGeos.has(g) && typeof g.dispose === 'function') {
        disposedGeos.add(g);
        try { g.dispose(); } catch (_) {}
      }
    };

    if (this.scene) {
      this.scene.traverse((obj) => {
        if (obj.geometry) disposeGeo(obj.geometry);
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach(disposeMat);
        }
      });
      this.scene.environment = null;
    }

    [
      this.shadowGeo, this.sparkGeo, this.projGeo, this.lightningGeo,
      this.afterimageGeo, this.ringGeo, this.fillDiscGeo, this.hpBgGeo, this.hpFillGeo
    ].forEach(disposeGeo);
    [
      this.shadowMat, this.hpBgMat, this.hpFillMatEnemy, this.hpFillMatElite,
      this.fireballMat, this.deflectedMat, this.katanaMat, this.goldMat
    ].forEach(disposeMat);
    disposeTex(this.shadowTex);
    disposeTex(this.envTex);
    this.envTex = null;

    if (this.renderer) {
      try {
        if (this.renderer.renderLists && typeof this.renderer.renderLists.dispose === 'function') {
          this.renderer.renderLists.dispose();
        }
      } catch (_) {}
      try { this.renderer.dispose(); } catch (_) {}
      if (!this.contextLost && typeof this.renderer.forceContextLoss === 'function') {
        try { this.renderer.forceContextLoss(); } catch (_) {}
      }
      this.renderer = null;
    }
    if (this.container) this.container.innerHTML = '';
  }
}

// Keep alias just in case an external reference still checks the old symbol
export const ToriiRun3DGame = SamuraiQuest3DGame;
