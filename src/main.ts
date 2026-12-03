// Dalaran: a floating mage city inside a snow globe whose glass is an arcane barrier.
// Shake it and loose mana drifts around instead of snow.
import * as THREE from 'three';
import './style.css';

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

app.innerHTML = `
  <canvas id="scene" aria-label="A pixel-art snow globe holding a floating city of mages"></canvas>
  <div id="speech" hidden></div>
  <header>
    <h1>Dalaran</h1>
    <p>the city in a globe</p>
  </header>
  <footer>
    <p id="hint">A demon has hold of the city. Drag the globe to shake it, drag beside it to turn it.</p>
    <div>
      <button id="shake" type="button">Shake</button>
      <button id="under" type="button">Look underneath</button>
    </div>
  </footer>
`;

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const speechEl = document.querySelector<HTMLElement>('#speech')!;
const shakeBtn = document.querySelector<HTMLButtonElement>('#shake')!;
const underBtn = document.querySelector<HTMLButtonElement>('#under')!;

// ---------- helpers ----------

const mulberry = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const rnd = mulberry(20261203);
const range = (a: number, b: number) => a + (b - a) * rnd();

const R = 10; // radius of the globe
const TOP = -0.9; // height of the city's ground

const gradient = new THREE.DataTexture(new Uint8Array([70, 135, 200, 255]), 4, 1, THREE.RedFormat);
gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
gradient.needsUpdate = true;

const toonCache = new Map<number, THREE.MeshToonMaterial>();
const toon = (color: number) => {
  let m = toonCache.get(color);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color, gradientMap: gradient });
    toonCache.set(color, m);
  }
  return m;
};
const glowCache = new Map<number, THREE.MeshBasicMaterial>();
const glow = (color: number) => {
  let m = glowCache.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color });
    glowCache.set(color, m);
  }
  return m;
};

// Hard-edged faces, so the low resolution reads as pixel art and not as blur.
const flat = <T extends THREE.BufferGeometry>(g: T) => {
  const n = g.toNonIndexed();
  n.computeVertexNormals();
  return n;
};

const C = {
  wall: 0xece4f7,
  wallShade: 0xcfc3e6,
  roof: 0x7b4fd6,
  roofDeep: 0x5a36b0,
  roofBlue: 0x4a67d8,
  gold: 0xe2b84a,
  paving: 0xb9aee0,
  plaza: 0xd9d0f2,
  rock: 0x5b4a7a,
  rockDark: 0x3d3158,
  tree: 0xd884e8,
  trunk: 0x6b4a5a,
  window: 0xffd27a,
  mana: 0x8fe9ff,
  wood: 0x4a2f3a,
  brass: 0xb98d3e,
};

const box = (w: number, h: number, d: number, mat: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
const cyl = (rt: number, rb: number, h: number, seg: number, mat: THREE.Material) =>
  new THREE.Mesh(flat(new THREE.CylinderGeometry(rt, rb, h, seg)), mat);
const cone = (r: number, h: number, seg: number, mat: THREE.Material) =>
  new THREE.Mesh(flat(new THREE.ConeGeometry(r, h, seg)), mat);

const polar = (a: number, r: number) => ({ x: Math.sin(a) * r, z: Math.cos(a) * r });

// ---------- renderer, camera ----------

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 1, 200);

let viewW = 1;
let viewH = 1;
const resize = () => {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  // About 330 rows of fat pixels whatever the screen.
  const px = Math.max(2, Math.round(Math.min(viewW * 1.1, viewH) / 330));
  renderer.setSize(Math.ceil(viewW / px), Math.ceil(viewH / px), false);
  camera.aspect = viewW / viewH;
  DIST = 49 * Math.max(1, 0.85 / camera.aspect); // step back on tall, narrow screens
  camera.updateProjectionMatrix();
};


scene.add(new THREE.HemisphereLight(0xcdbcff, 0x2a1d4a, 1.15));
const sun = new THREE.DirectionalLight(0xfff0dd, 1.5);
sun.position.set(-8, 14, 10);
scene.add(sun);
// A weak light from below, so the underside of the rock is not a black lump.
const fill = new THREE.DirectionalLight(0x9d7cff, 0.7);
fill.position.set(6, -12, 8);
scene.add(fill);

// Stars behind everything.
{
  const n = 500;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3(range(-1, 1), range(-1, 1), range(-1, 1)).normalize().multiplyScalar(range(80, 120));
    pos.set([v.x, v.y, v.z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfc4ff, size: 1, sizeAttenuation: false })));
}

// Everything that moves when the globe is shaken.
const globe = new THREE.Group();
scene.add(globe);

// ---------- the floating rock ----------

{
  const g = new THREE.ConeGeometry(7.15, 6.6, 14, 6, true);
  g.rotateX(Math.PI);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    if (y > 3.2) continue; // keep the rim round, under the paving
    // Jitter from the position itself, so the seam's doubled vertices stay together.
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
    const j = (h - Math.floor(h) - 0.5) * 1.5;
    const len = Math.hypot(x, z) || 1;
    p.setXYZ(i, x + (x / len) * j, y + j * 0.5, z + (z / len) * j);
  }
  const rock = new THREE.Mesh(flat(g), toon(C.rock));
  rock.position.y = TOP - 0.3 - 3.3;
  globe.add(rock);

  // Darker crags hanging under it.
  for (let i = 0; i < 9; i++) {
    const { x, z } = polar(range(0, Math.PI * 2), range(0.5, 4));
    const crag = cone(range(0.5, 1.1), range(1.2, 2.6), 5, toon(C.rockDark));
    crag.rotation.x = Math.PI;
    crag.position.set(x, TOP - 2.2 - (1 - Math.hypot(x, z) / 7) * 4.6, z);
    globe.add(crag);
  }

  const ground = cyl(7.15, 7.15, 0.3, 14, toon(C.paving));
  ground.position.y = TOP - 0.15;
  globe.add(ground);
  const rim = cyl(7.3, 7.15, 0.22, 14, toon(C.gold));
  rim.position.y = TOP - 0.4;
  globe.add(rim);
}

// ---------- the city ----------

const city = new THREE.Group();
city.position.y = TOP;
globe.add(city);

const addWindows = (parent: THREE.Object3D, r: number, y: number, count: number, phase = 0) => {
  for (let i = 0; i < count; i++) {
    const a = phase + (i / count) * Math.PI * 2;
    const w = box(0.14, 0.24, 0.06, glow(C.window));
    const { x, z } = polar(a, r);
    w.position.set(x, y, z);
    w.rotation.y = a;
    parent.add(w);
  }
};

const spire = (x: number, z: number, r: number, h: number, roof: number) => {
  const g = new THREE.Group();
  const body = cyl(r * 0.85, r, h, 6, toon(C.wall));
  body.position.y = h / 2;
  const band = cyl(r * 1.08, r * 1.08, 0.14, 6, toon(C.gold));
  band.position.y = h;
  const hat = cone(r * 1.25, h * 0.55, 6, toon(roof));
  hat.position.y = h + h * 0.275;
  const tip = box(0.1, 0.3, 0.1, glow(C.mana));
  tip.position.y = h + h * 0.55 + 0.1;
  g.add(body, band, hat, tip);
  addWindows(g, r * 0.93, h * 0.35, 3, rnd() * 6);
  addWindows(g, r * 0.88, h * 0.72, 3, rnd() * 6);
  g.position.set(x, 0, z);
  city.add(g);
};

const house = (x: number, z: number, a: number) => {
  const g = new THREE.Group();
  const w = range(0.7, 1);
  const h = range(0.55, 0.9);
  const body = box(w, h, w * 0.85, toon(rnd() < 0.5 ? C.wall : C.wallShade));
  body.position.y = h / 2;
  const top = cone(w * 0.78, range(0.5, 0.8), 4, toon([C.roof, C.roofDeep, C.roofBlue][Math.floor(rnd() * 3)]!));
  top.rotation.y = Math.PI / 4;
  top.scale.z = 0.85;
  top.position.y = h + 0.3;
  const win = box(0.14, 0.16, 0.04, glow(C.window));
  win.position.set(range(-0.2, 0.2), h * 0.55, w * 0.425 + 0.01);
  g.add(body, top, win);
  g.position.set(x, 0, z);
  g.rotation.y = a;
  city.add(g);
};

const tree = (x: number, z: number) => {
  const t = box(0.1, 0.3, 0.1, toon(C.trunk));
  t.position.set(x, 0.15, z);
  const leaves = cone(0.3, 0.7, 5, toon(C.tree));
  leaves.position.set(x, 0.6, z);
  city.add(t, leaves);
};

// Citadel in the middle: three stacked tiers, a tall roof and a floating orb.
const orb = new THREE.Mesh(flat(new THREE.IcosahedronGeometry(0.42, 0)), glow(0xd9c2ff));
const orbLight = new THREE.PointLight(0xb48cff, 30, 16, 1.6);
{
  const g = new THREE.Group();
  let y = 0;
  const tiers: [number, number][] = [
    [1.7, 2.3],
    [1.2, 2.6],
    [0.82, 2],
  ];
  for (const [r, h] of tiers) {
    const tier = cyl(r * 0.9, r, h, 8, toon(C.wall));
    tier.position.y = y + h / 2;
    const ledge = cyl(r * 1.12, r * 1.02, 0.18, 8, toon(C.gold));
    ledge.position.y = y + h;
    g.add(tier, ledge);
    addWindows(g, r * 0.96, y + h * 0.5, r > 1 ? 6 : 4, y);
    y += h;
  }
  const hat = cone(1.05, 2.1, 8, toon(C.roofDeep));
  hat.position.y = y + 1.05;
  g.add(hat);
  // Four small turrets on the first ledge.
  for (let i = 0; i < 4; i++) {
    const { x, z } = polar((i / 4) * Math.PI * 2 + Math.PI / 4, 1.55);
    const t = cyl(0.26, 0.3, 1.1, 5, toon(C.wallShade));
    t.position.set(x, 2.3 + 0.55, z);
    const th = cone(0.38, 0.7, 5, toon(C.roof));
    th.position.set(x, 2.3 + 1.45, z);
    g.add(t, th);
  }
  orb.position.y = y + 2.75;
  orbLight.position.y = y + 2.75;
  g.add(orb, orbLight);
  city.add(g);
}

const PLAZA_Z = 3.7;
const TERRACE_A = Math.PI / 2;
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// Spires in a ring, then houses and trees wherever there is room.
const taken: { x: number; z: number; r: number }[] = [
  { x: 0, z: 0, r: 2.3 },
  { x: 0, z: PLAZA_Z, r: 1.9 },
  { x: 6.2, z: 0, r: 1.5 },
];
const free = (x: number, z: number, r: number) => taken.every((t) => Math.hypot(t.x - x, t.z - z) > t.r + r);

for (const [a, r, h] of [
  [0.95, 4.9, 3.6],
  [2.25, 4.7, 4.4],
  [3.14, 5.2, 3.2],
  [4.05, 4.6, 4.8],
  [5.3, 4.9, 3.8],
  [2.75, 2.9, 3],
  [3.7, 3, 2.6],
] as const) {
  const { x, z } = polar(a, r);
  spire(x, z, 0.5 + h * 0.06, h, [C.roof, C.roofBlue, C.roofDeep][Math.floor(rnd() * 3)]!);
  taken.push({ x, z, r: 0.9 });
}
for (let i = 0; i < 400; i++) {
  const a = range(0, Math.PI * 2);
  const r = range(2.6, 6.3);
  const { x, z } = polar(a, r);
  if (!free(x, z, 0.62)) continue;
  house(x, z, a + (rnd() < 0.5 ? 0 : Math.PI / 2));
  taken.push({ x, z, r: 0.62 });
}
for (let i = 0; i < 200; i++) {
  const { x, z } = polar(range(0, Math.PI * 2), range(2.4, 6.6));
  if (!free(x, z, 0.25)) continue;
  tree(x, z);
  taken.push({ x, z, r: 0.25 });
}

// Low wall around the edge, open where the terrace is.
for (let i = 0; i < 40; i++) {
  const a = (i / 40) * Math.PI * 2;
  if (angleGap(a, TERRACE_A) < 0.2) continue;
  const { x, z } = polar(a, 6.95);
  const seg = box(1.12, i % 2 ? 0.34 : 0.46, 0.2, toon(C.wallShade));
  seg.position.set(x, 0.2, z);
  seg.rotation.y = a;
  city.add(seg);
}

// ---------- plaza: the ronin and the crowd ----------

type Figure = THREE.Group & { userData: { phase: number; baseY: number } };
const robes = [0x8a5cf0, 0x4f7be0, 0xd8597a, 0x3fa58c, 0xe2a23c, 0x9aa3c7, 0xc45ad0, 0x5b6ee1];
const figure = (robe: number, scale = 1): Figure => {
  const g = new THREE.Group() as Figure;
  const body = box(0.2, 0.3, 0.16, toon(robe));
  body.position.y = 0.15;
  const head = box(0.16, 0.14, 0.14, toon(0xf2c9a4));
  head.position.y = 0.37;
  g.add(body, head);
  g.scale.setScalar(scale);
  g.userData = { phase: rnd() * 6.28, baseY: 0 };
  return g;
};

const plaza = cyl(1.9, 1.9, 0.06, 12, toon(C.plaza));
plaza.position.set(0, 0.03, PLAZA_Z);
city.add(plaza);
const dais = cyl(0.5, 0.6, 0.3, 8, toon(C.gold));
dais.position.set(0, 0.15, PLAZA_Z - 1.05);
city.add(dais);

const ronin = figure(0x6a35c9, 1.5);
{
  const hat = cone(0.16, 0.34, 4, toon(0x6a35c9));
  hat.position.y = 0.6;
  const brim = box(0.34, 0.04, 0.34, toon(0x6a35c9));
  brim.position.y = 0.45;
  const staff = box(0.04, 0.7, 0.04, toon(C.trunk));
  staff.position.set(0.2, 0.3, 0.05);
  const gem = box(0.1, 0.1, 0.1, glow(C.mana));
  gem.position.set(0.2, 0.7, 0.05);
  gem.name = 'gem';
  ronin.add(hat, brim, staff, gem);
  ronin.position.set(0, 0.3, PLAZA_Z - 1.05);
  ronin.userData.baseY = 0.3;
  city.add(ronin);
}

const crowd: Figure[] = [];
for (let row = 0; row < 3; row++) {
  const n = 5 + row * 2;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n - 0.5) * 2.3 + range(-0.06, 0.06);
    const r = 1.0 + row * 0.42 + range(-0.05, 0.05);
    const f = figure(robes[Math.floor(rnd() * robes.length)]!);
    f.position.set(Math.sin(a) * r, 0.06, PLAZA_Z - 1.05 + Math.cos(a) * r);
    f.rotation.y = a + Math.PI;
    f.userData.baseY = 0.06;
    crowd.push(f);
    city.add(f);
  }
}

// ---------- landing terrace and the flyers ----------

const TERRACE = new THREE.Vector3(7.25, 0, 0);
{
  const deck = cyl(1.75, 1.6, 0.26, 10, toon(C.plaza));
  deck.position.set(TERRACE.x, -0.05, 0);
  const edge = cyl(1.85, 1.85, 0.1, 10, toon(C.gold));
  edge.position.set(TERRACE.x, -0.2, 0);
  const brace = cone(1.5, 1.6, 6, toon(C.rock));
  brace.rotation.x = Math.PI;
  brace.position.set(TERRACE.x - 0.4, -1.05, 0);
  city.add(deck, edge, brace);
  for (let i = 0; i < 5; i++) {
    const a = TERRACE_A + ((i - 2) / 2) * 1.25;
    const post = box(0.08, 0.5, 0.08, toon(C.gold));
    post.position.set(TERRACE.x + Math.sin(a) * 1.6, 0.3, Math.cos(a) * 1.6);
    const lamp = box(0.14, 0.14, 0.14, glow(C.mana));
    lamp.position.copy(post.position).setY(0.6);
    city.add(post, lamp);
  }
}

interface Flyer {
  root: THREE.Group;
  wings: [THREE.Mesh, THREE.Mesh];
  rider: Figure;
  walker: Figure;
  offset: number;
  side: number;
  inside: boolean;
}
const makeFlyer = (bodyColor: number, wingColor: number, robe: number, offset: number, side: number): Flyer => {
  const root = new THREE.Group();
  const body = box(0.3, 0.26, 0.7, toon(bodyColor));
  const head = box(0.2, 0.2, 0.24, toon(bodyColor));
  head.position.set(0, 0.12, 0.44);
  const beak = box(0.08, 0.08, 0.14, toon(C.gold));
  beak.position.set(0, 0.08, 0.62);
  const tail = box(0.12, 0.06, 0.4, toon(wingColor));
  tail.position.set(0, 0.04, -0.5);
  const wing = (s: number) => {
    const w = box(0.8, 0.05, 0.42, toon(wingColor));
    w.geometry.translate(0.4 * s, 0, 0);
    w.position.set(0.12 * s, 0.1, 0.02);
    return w;
  };
  const wings: [THREE.Mesh, THREE.Mesh] = [wing(-1), wing(1)];
  const rider = figure(robe, 0.9);
  rider.position.set(0, 0.12, -0.05);
  root.add(body, head, beak, tail, wings[0], wings[1], rider);
  const walker = figure(robe, 0.9);
  walker.visible = false;
  city.add(root, walker);
  return { root, wings, rider, walker, offset, side, inside: false };
};
const flyers = [
  makeFlyer(0xf0e6d2, 0xc9a25e, 0x4f7be0, 0, 1),
  makeFlyer(0x6e7fd6, 0x3d4a9a, 0xd8597a, 11.5, -1),
];

const bezier = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, t: number, out: THREE.Vector3) => {
  const u = 1 - t;
  return out.set(
    u * u * a.x + 2 * u * t * b.x + t * t * c.x,
    u * u * a.y + 2 * u * t * b.y + t * t * c.y,
    u * u * a.z + 2 * u * t * b.z + t * t * c.z,
  );
};
const ease = (t: number) => t * t * (3 - 2 * t);

// ---------- the drain underneath ----------

const DRAIN_DIR = new THREE.Vector3(Math.sin(0.75), -0.55, Math.cos(0.75)).normalize();
const DRAIN_MOUTH = new THREE.Vector3(Math.sin(0.75) * 3.1, -5.0, Math.cos(0.75) * 3.1).addScaledVector(DRAIN_DIR, 1.0);
{
  const pipe = cyl(0.62, 0.62, 2.2, 8, toon(0x6c7684));
  const lip = cyl(0.76, 0.76, 0.24, 8, toon(0x97a3b3));
  lip.position.y = 1.1;
  const hole = cyl(0.52, 0.52, 0.26, 8, glow(0x120b1e));
  hole.position.y = 1.12;
  const g = new THREE.Group();
  g.add(pipe, lip, hole);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), DRAIN_DIR);
  g.position.copy(DRAIN_MOUTH).addScaledVector(DRAIN_DIR, -1.1);
  globe.add(g);
}

const drips = Array.from({ length: 4 }, (_, i) => {
  const d = box(0.1, 0.16, 0.1, glow(0x79e6a0));
  d.userData = { t: i * 0.6 };
  globe.add(d);
  return d;
});

const dropper = figure(0x3fa58c, 1.1);
dropper.visible = false;
globe.add(dropper);
const dropVel = new THREE.Vector3();
let dropTimer = 3;

const puff = new THREE.Mesh(flat(new THREE.IcosahedronGeometry(0.5, 0)), glow(0xe2c8ff));
puff.visible = false;
globe.add(puff);
let puffAge = 1;

// ---------- the barrier ----------

const MAX_RIPPLES = 8;
const ripples = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 1, 0, -100));
let rippleIndex = 0;
const domeUniforms = {
  uTime: { value: 0 },
  uEnergy: { value: 0 },
  uRipples: { value: ripples },
};
const dome = new THREE.Mesh(
  new THREE.SphereGeometry(R, 48, 32),
  new THREE.ShaderMaterial({
    uniforms: domeUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uEnergy;
      uniform vec4 uRipples[${MAX_RIPPLES}];
      varying vec3 vDir;
      varying vec3 vNormalV;
      varying vec3 vViewV;
      void main() {
        float facing = abs(dot(normalize(vNormalV), normalize(vViewV)));
        float fresnel = pow(1.0 - facing, 2.2);

        // A slow lattice of wards crawling over the shell.
        float lat = asin(clamp(vDir.y, -1.0, 1.0));
        float lon = atan(vDir.z, vDir.x);
        float bands = step(0.93, fract(lat * 5.0 + uTime * 0.03));
        float spokes = step(0.94, fract(lon * 3.82 + lat * 1.5 - uTime * 0.02));
        float lattice = max(bands, spokes);

        float rings = 0.0;
        for (int i = 0; i < ${MAX_RIPPLES}; i++) {
          float age = uTime - uRipples[i].w;
          if (age < 0.0 || age > 2.5) continue;
          float d = acos(clamp(dot(vDir, uRipples[i].xyz), -1.0, 1.0)) * ${R.toFixed(1)};
          float ring = 1.0 - smoothstep(0.0, 0.45, abs(d - age * 7.0));
          rings += ring * (1.0 - age / 2.5);
        }

        vec3 violet = vec3(0.56, 0.3, 1.0);
        vec3 pale = vec3(0.86, 0.74, 1.0);
        float glow = 0.05 + fresnel * 0.62 + lattice * (0.07 + fresnel * 0.2) + rings * 0.55 + uEnergy * 0.1;
        vec3 col = mix(violet, pale, clamp(fresnel * 0.7 + rings, 0.0, 1.0));
        if (!gl_FrontFacing) glow *= 0.45;
        gl_FragColor = vec4(col, clamp(glow, 0.0, 0.92));
      }
    `,
  }),
);
dome.renderOrder = 3;
globe.add(dome);

const addRipple = (dir: THREE.Vector3) => {
  const r = ripples[rippleIndex++ % MAX_RIPPLES]!;
  const n = dir.clone().normalize();
  r.set(n.x, n.y, n.z, domeUniforms.uTime.value);
};

// ---------- the stand ----------

{
  const cup = cyl(4.3, 5.4, 1.5, 12, toon(C.wood));
  cup.position.y = -R - 0.35;
  const ring = cyl(4.45, 4.45, 0.24, 12, toon(C.brass));
  ring.position.y = -R + 0.4;
  const foot = cyl(5.9, 6.2, 0.6, 12, toon(0x38232c));
  foot.position.y = -R - 1.4;
  const band = cyl(5.5, 5.5, 0.2, 12, toon(C.brass));
  band.position.y = -R - 1.05;
  globe.add(cup, ring, foot, band);
}

// ---------- mana motes ----------

const MOTES = 1600;
const mPos = new Float32Array(MOTES * 3);
const mVel = new Float32Array(MOTES * 3);
const mCol = new Float32Array(MOTES * 3);
const mAsleep = new Uint8Array(MOTES);
const mSeed = new Float32Array(MOTES);
const palette = [new THREE.Color(0x8fe9ff), new THREE.Color(0xc9a6ff), new THREE.Color(0xffffff), new THREE.Color(0x6fb6ff)];
for (let i = 0; i < MOTES; i++) {
  const v = new THREE.Vector3(range(-1, 1), range(-0.2, 1), range(-1, 1)).normalize().multiplyScalar(Math.cbrt(rnd()) * 9);
  mPos.set([v.x, v.y, v.z], i * 3);
  mVel.set([range(-2, 2), range(-1, 2), range(-2, 2)], i * 3);
  const c = palette[Math.floor(rnd() * palette.length)]!;
  mCol.set([c.r, c.g, c.b], i * 3);
  mSeed[i] = rnd();
}
const moteGeo = new THREE.BufferGeometry();
moteGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
moteGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
const motes = new THREE.Points(
  moteGeo,
  new THREE.PointsMaterial({
    size: 2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
);
motes.frustumCulled = false;
motes.renderOrder = 2;
globe.add(motes);

const INNER = R - 0.35;
const stepMotes = (dt: number, t: number, ax: number, ay: number, az: number, energy: number) => {
  const wakeAll = energy > 5;
  const dragK = Math.exp(-1.3 * dt);
  for (let i = 0; i < MOTES; i++) {
    const k = i * 3;
    const seed = mSeed[i]!;
    if (mAsleep[i]) {
      // A few always lift off on their own, so the city never looks dead.
      if (wakeAll || rnd() < 0.0006) {
        mAsleep[i] = 0;
        mVel[k] = range(-1, 1) * (1 + energy * 0.2);
        mVel[k + 1] = range(0.6, 2.2) * (1 + energy * 0.15);
        mVel[k + 2] = range(-1, 1) * (1 + energy * 0.2);
      } else continue;
    }
    let x = mPos[k]!;
    let y = mPos[k + 1]!;
    let z = mPos[k + 2]!;
    let vx = mVel[k]!;
    let vy = mVel[k + 1]!;
    let vz = mVel[k + 2]!;

    const push = 0.25 + seed * 0.6;
    vx -= ax * dt * push;
    vy -= ay * dt * push;
    vz -= az * dt * push;
    // Lazy swirl around the citadel plus a little wander.
    vx += (-z * 0.05 + Math.sin(y * 0.8 + t * 0.9 + seed * 40) * 0.5) * dt;
    vz += (x * 0.05 + Math.cos(y * 0.7 + t * 0.8 + seed * 70) * 0.5) * dt;
    vy -= (0.75 + seed * 0.5) * dt;
    vx *= dragK;
    vy *= dragK;
    vz *= dragK;
    const sp = Math.hypot(vx, vy, vz);
    if (sp > 16) {
      vx *= 16 / sp;
      vy *= 16 / sp;
      vz *= 16 / sp;
    }
    const prevY = y;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    // Settle on the city's ground.
    if (vy < 0 && prevY >= TOP && y < TOP + 0.04 && Math.hypot(x, z) < 7.1) {
      y = TOP + 0.04 + seed * 0.05;
      if (sp < 2.5) mAsleep[i] = 1;
      else vy = -vy * 0.3;
    }
    // Stay inside the barrier, sliding down its curve.
    const r = Math.hypot(x, y, z);
    if (r > INNER) {
      const nx = x / r;
      const ny = y / r;
      const nz = z / r;
      x = nx * INNER;
      y = ny * INNER;
      z = nz * INNER;
      const vn = vx * nx + vy * ny + vz * nz;
      if (vn > 0) {
        vx -= vn * nx * 1.3;
        vy -= vn * ny * 1.3;
        vz -= vn * nz * 1.3;
      }
      if (y < -INNER + 0.25 + seed * 1.6 && sp < 1.6) mAsleep[i] = 1;
    }
    mPos[k] = x;
    mPos[k + 1] = y;
    mPos[k + 2] = z;
    mVel[k] = vx;
    mVel[k + 1] = vy;
    mVel[k + 2] = vz;
  }
  moteGeo.getAttribute('position').needsUpdate = true;
};

// ---------- the speech ----------

const SPEECH = [
  'Citizen of Dalaran!',
  'Raise your eyes to the skies and observe!',
  'Today our world’s destruction has been averted in defiance of our very makers!',
  'Algalon the Observer, herald of the titans, has been defeated by our brave comrades in the depths of the titan city of Ulduar.',
  'Algalon was sent here to judge the fate of our world.',
  'He found a planet whose races had deviated from the titans’ blueprints.',
  'A planet where not everything had gone according to plan.',
  'Cold logic deemed our world not worth saving.',
  'Cold logic, however, does not account for the power of free will.',
  'It’s up to each of us to prove this is a world worth saving.',
  'That our lives… our lives are worth living.',
];
const SHAKEN = [
  'The demon has us again! Hold on to your hats!',
  'Stay calm! It is only the demon again.',
  'Mind the mana! It gets in everything.',
];
let line = SPEECH[0]!;
let lineIndex = 0;
let shakenIndex = 0;
let typed = 0;
let lineAge = 0;
const say = (text: string) => {
  line = text;
  typed = 0;
  lineAge = 0;
};

// ---------- shaking and turning ----------

const globePos = new THREE.Vector3();
const globeVel = new THREE.Vector3();
const prevVel = new THREE.Vector3();
const dragTarget = new THREE.Vector3();
let grabbing = false;
let turning = false;
let azimuth = 0.25;
let elevation = location.hash.includes('under') ? -0.5 : 0.2;
let elevationGoal = elevation;
let lookingUnder = location.hash.includes('under');
let idle = 0;
let energy = 0;
let jump = 0;
let shakenCooldown = 0;
let autoShake = 0;
const last = { x: 0, y: 0 };
const start = { x: 0, y: 0 };
const camRight = new THREE.Vector3();
const camUp = new THREE.Vector3();
let DIST = 49;

window.addEventListener('resize', resize);
resize();

const globeScreen = () => {
  const c = globePos.clone().project(camera);
  const radius = (R / (DIST * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))) * (viewH / 2);
  return { x: (c.x * 0.5 + 0.5) * viewW, y: (-c.y * 0.5 + 0.5) * viewH, radius };
};

const raycaster = new THREE.Raycaster();
const touchBarrier = (clientX: number, clientY: number) => {
  raycaster.setFromCamera(new THREE.Vector2((clientX / viewW) * 2 - 1, -(clientY / viewH) * 2 + 1), camera);
  const hit = raycaster.ray.intersectSphere(new THREE.Sphere(globePos, R), new THREE.Vector3());
  if (hit) addRipple(globe.worldToLocal(hit));
};

let motionAsked = false;
const askForMotion = () => {
  if (motionAsked) return;
  motionAsked = true;
  const D = window.DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
  D?.requestPermission?.().catch(() => undefined);
};

canvas.addEventListener('pointerdown', (e) => {
  askForMotion();
  canvas.setPointerCapture(e.pointerId);
  last.x = start.x = e.clientX;
  last.y = start.y = e.clientY;
  const g = globeScreen();
  idle = 0;
  if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < g.radius) {
    grabbing = true;
    dragTarget.set(0, 0, 0);
    touchBarrier(e.clientX, e.clientY);
  } else turning = true;
});
canvas.addEventListener('pointermove', (e) => {
  const dx = e.clientX - last.x;
  const dy = e.clientY - last.y;
  last.x = e.clientX;
  last.y = e.clientY;
  if (grabbing) {
    const unit = (2 * DIST * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / viewH;
    dragTarget
      .set(0, 0, 0)
      .addScaledVector(camRight, (e.clientX - start.x) * unit)
      .addScaledVector(camUp, -(e.clientY - start.y) * unit)
      .clampLength(0, 4.5);
  } else if (turning) {
    azimuth -= dx * 0.008;
    elevationGoal = THREE.MathUtils.clamp(elevationGoal + dy * 0.006, -0.6, 0.95);
    lookingUnder = elevationGoal < -0.2;
    underBtn.textContent = lookingUnder ? 'Look from above' : 'Look underneath';
  }
  idle = 0;
});
const release = () => {
  grabbing = false;
  turning = false;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

const shake = () => {
  autoShake = 0.7;
  idle = 0;
};
shakeBtn.addEventListener('click', shake);
underBtn.addEventListener('click', () => {
  lookingUnder = !lookingUnder;
  elevationGoal = lookingUnder ? -0.5 : 0.2;
  underBtn.textContent = lookingUnder ? 'Look from above' : 'Look underneath';
  idle = 0;
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLButtonElement) return;
  if (e.code === 'Space') {
    e.preventDefault();
    shake();
  } else if (e.code === 'ArrowLeft') azimuth -= 0.15;
  else if (e.code === 'ArrowRight') azimuth += 0.15;
  else if (e.code === 'ArrowUp') elevationGoal = Math.min(0.95, elevationGoal + 0.1);
  else if (e.code === 'ArrowDown') elevationGoal = Math.max(-0.6, elevationGoal - 0.1);
  else return;
  idle = 0;
});
window.addEventListener('devicemotion', (e) => {
  const a = e.acceleration;
  if (!a || a.x === null || a.y === null) return;
  if (Math.hypot(a.x, a.y, a.z ?? 0) < 6) return;
  globeVel.addScaledVector(camRight, a.x * 0.5).addScaledVector(camUp, a.y * 0.5);
});

if (lookingUnder) underBtn.textContent = 'Look from above';

// ---------- the demon ----------
// He stands behind the globe wherever it is looked at from, with a claw on each side of it.

const demon = new THREE.Group();
scene.add(demon);
const D = { skin: 0x4a1626, skinLight: 0x6e2233, horn: 0x241720, bone: 0xcbb89a, eye: 0xffa030 };
const demonHead = new THREE.Group();
const demonEyes: THREE.Mesh[] = [];
{
  const skull = box(9, 8, 7, toon(D.skin));
  const brow = box(9.6, 1.4, 1.6, toon(D.horn));
  brow.position.set(0, 1.9, 3.4);
  brow.rotation.x = 0.2;
  const nose = box(1.6, 3, 1.4, toon(D.skinLight));
  nose.position.set(0, -0.2, 3.9);
  const jaw = box(7, 3, 6, toon(D.skinLight));
  jaw.position.set(0, -5, 0.6);
  const mouth = box(5, 0.7, 0.4, glow(0xff5a1f));
  mouth.position.set(0, -3.9, 3.5);
  demonHead.add(skull, brow, nose, jaw, mouth);
  for (const s of [-1, 1]) {
    const eye = box(2.1, 0.8, 0.5, glow(D.eye));
    eye.position.set(s * 2.4, 0.7, 3.6);
    eye.rotation.z = s * 0.22;
    demonEyes.push(eye);
    for (const x of [1.2, 2.4]) {
      const fang = cone(0.45, 1.5, 4, toon(D.bone));
      fang.position.set(s * x, -3.2, 3.6);
      demonHead.add(fang);
    }
    // Horns: three thick segments sweeping out and up, ending in a bone tip.
    const steps: [number, number, number, number][] = [
      [5.6, 3.6, 2.2, 0.9],
      [8.2, 5.6, 1.8, 0.45],
      [9.6, 8.4, 1.3, 0.1],
    ];
    for (const [x, y, w, tilt] of steps) {
      const seg = box(w, 3.6, w, toon(D.horn));
      seg.position.set(s * x, y, -0.5);
      seg.rotation.z = -s * tilt;
      demonHead.add(seg);
    }
    const tip = cone(0.75, 2.4, 4, toon(D.bone));
    tip.position.set(s * 9.8, 11.2, -0.5);
    demonHead.add(eye, tip);
  }
  demonHead.position.set(0, 13, -13.5);
  const neck = box(6, 6, 5, toon(D.skin));
  neck.position.set(0, 6, -15);
  const chest = box(34, 14, 9, toon(D.skin));
  chest.position.set(0, -3, -19);
  demon.add(demonHead, neck, chest);
  for (const s of [-1, 1]) {
    const pad = box(8, 5, 10, toon(D.horn));
    pad.position.set(s * 15, 5, -18);
    const spike = cone(1.6, 5, 4, toon(D.bone));
    spike.position.set(s * 16, 9.5, -18);
    spike.rotation.z = -s * 0.4;
    demon.add(pad, spike);
  }
}

const makeHand = (s: number) => {
  const hand = new THREE.Group();
  const palm = box(1.8, 7.5, 5.5, toon(D.skin));
  hand.add(palm);
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Group();
    const bone = box(1.3, 1.3, 5.2, toon(D.skinLight));
    bone.position.z = 2.6;
    const claw = cone(0.6, 1.8, 4, toon(D.bone));
    claw.rotation.x = Math.PI / 2;
    claw.position.z = 6;
    finger.add(bone, claw);
    finger.position.set(0, -2.9 + i * 1.95, 2.4);
    finger.rotation.y = -s * 0.42;
    hand.add(finger);
  }
  const arm = box(3.4, 3.4, 1, toon(D.skin));
  demon.add(hand, arm);
  return { hand, arm, s, shoulder: new THREE.Vector3(s * 14.5, 2, -16) };
};
const demonHands = [makeHand(-1), makeHand(1)];
let grip = 0;
let bored = 0;
let swayAmount = 0;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

const stepDemon = (dt: number, t: number, az: number) => {
  demon.rotation.y = az;
  const want = grabbing || autoShake > 0 || energy > 2.5 ? 1 : 0;
  grip += (want - grip) * Math.min(1, dt * (want ? 14 : 2.5));
  // The globe's place as the demon sees it.
  const local = tmp.copy(globePos).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -az);
  for (const h of demonHands) {
    h.hand.position.set(local.x + h.s * (R + 2.6 - grip * 1.5), local.y - 1 + Math.sin(t * 1.1 + h.s) * 0.25, local.z - 1.5);
    h.hand.rotation.z = h.s * 0.08 * (1 - grip);
    const d = tmp2.copy(h.hand.position).sub(h.shoulder);
    const len = d.length();
    h.arm.position.copy(h.shoulder).addScaledVector(d, 0.5);
    h.arm.quaternion.setFromUnitVectors(Z_AXIS, d.divideScalar(len));
    h.arm.scale.z = len;
  }
  demonHead.rotation.z = -local.x * 0.03 + Math.sin(t * 0.5) * 0.03;
  demonHead.rotation.x = 0.16 + grip * 0.08;
  demonHead.position.y = 13 + Math.sin(t * 0.8) * 0.2;
  for (const e of demonEyes) e.scale.y = 1 + grip * 0.9 + Math.sin(t * 7) * 0.08 * grip;
};

// ---------- the loop ----------

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const flyStart = new THREE.Vector3();
const flyMid = new THREE.Vector3();
const flyEnd = new THREE.Vector3();
const speechAnchor = new THREE.Vector3();
let time = 0;
let prevNow = performance.now();

const stepFlyer = (f: Flyer, t: number, dt: number) => {
  const CYCLE = 23;
  const c = (t + f.offset) % CYCLE;
  const spot = tmp2.set(TERRACE.x + 0.25, 0.22, 0.75 * f.side);
  const gate = TERRACE.x - 1.5;
  let flap = 9;
  f.walker.visible = false;
  f.rider.visible = true;
  f.root.visible = true;
  const before = f.root.position.clone();

  if (c < 6) {
    // Coming in from outside the barrier.
    flyStart.set(17, 7, 9 * f.side);
    flyMid.set(12, 1.5, 3 * f.side);
    bezier(flyStart, flyMid, spot, ease(c / 6), f.root.position);
    flap = c > 5 ? 14 : 8;
  } else if (c < 12) {
    // Landed: the rider walks into the city, and a little later comes back.
    f.root.position.copy(spot);
    flap = 1.5;
    const s = c - 6;
    f.rider.visible = s < 0.6 || s > 5.4;
    f.walker.visible = !f.rider.visible;
    const out = s < 3 ? (s - 0.6) / 1.8 : 1 - (s - 3.6) / 1.8;
    const w = THREE.MathUtils.clamp(out, 0, 1);
    f.walker.position.set(THREE.MathUtils.lerp(spot.x - 0.4, gate, w), 0.1 + Math.abs(Math.sin(s * 9)) * 0.05, spot.z * (1 - w * 0.6));
    f.walker.rotation.y = s < 3 ? -Math.PI / 2 : Math.PI / 2;
    if (w >= 1) f.walker.visible = false;
  } else if (c < 18) {
    flyEnd.set(15, 9, -10 * f.side);
    flyMid.set(11, 1, -2 * f.side);
    bezier(spot, flyMid, flyEnd, ease((c - 12) / 6), f.root.position);
    flap = c < 13 ? 14 : 8;
  } else {
    f.root.visible = false;
    f.inside = false;
    return;
  }

  // Face the way it is going; on the ground, face the city.
  const d = tmp.copy(f.root.position).sub(before);
  if (c >= 6 && c < 12) {
    f.root.rotation.set(0, -Math.PI / 2, 0);
  } else if (d.lengthSq() > 1e-8) {
    f.root.rotation.set(-Math.atan2(d.y, Math.hypot(d.x, d.z)) * 0.6, Math.atan2(d.x, d.z), 0);
  }
  const beat = Math.sin(t * flap + f.offset) * (flap < 2 ? 0.12 : 0.7);
  f.wings[0].rotation.z = -beat;
  f.wings[1].rotation.z = beat;

  // The barrier ripples where they pass through it.
  const world = tmp.copy(f.root.position).setY(f.root.position.y + TOP);
  const inside = world.length() < R;
  if (inside !== f.inside && dt > 0) addRipple(world);
  f.inside = inside;
};

const step = (dt: number) => {
  time += dt;
  idle += dt;
  domeUniforms.uTime.value = time;

  // Camera: turn by hand, sway gently when left alone.
  elevation += (elevationGoal - elevation) * Math.min(1, dt * 4);
  swayAmount += ((idle > 4 ? 1 : 0) - swayAmount) * Math.min(1, dt * 0.8);
  const sway = Math.sin(time * 0.17) * 0.22 * swayAmount;
  const az = azimuth + sway;
  camera.position.set(Math.sin(az) * Math.cos(elevation) * DIST, Math.sin(elevation) * DIST - 2.2, Math.cos(az) * Math.cos(elevation) * DIST);
  camera.lookAt(0, -2.2, 0);
  camera.updateMatrixWorld();
  camRight.setFromMatrixColumn(camera.matrixWorld, 0);
  camUp.setFromMatrixColumn(camera.matrixWorld, 1);

  // The globe: follows the hand, springs back when let go.
  if (autoShake > 0) {
    autoShake -= dt;
    globeVel
      .addScaledVector(camRight, Math.sin(time * 38) * 900 * dt)
      .addScaledVector(camUp, Math.cos(time * 31) * 600 * dt);
  }
  const target = grabbing ? dragTarget : tmp.set(0, 0, 0);
  const stiff = grabbing ? 260 : 90;
  const damp = grabbing ? 22 : 7;
  globeVel.x += ((target.x - globePos.x) * stiff - globeVel.x * damp) * dt;
  globeVel.y += ((target.y - globePos.y) * stiff - globeVel.y * damp) * dt;
  globeVel.z += ((target.z - globePos.z) * stiff - globeVel.z * damp) * dt;
  globePos.addScaledVector(globeVel, dt);
  globe.position.copy(globePos);
  globe.rotation.z = -globePos.dot(camRight) * 0.045;

  stepDemon(dt, time, az);
  // Left alone, he gets bored and shakes it himself.
  bored = idle < 0.1 ? 0 : bored + dt;
  if (bored > 22) {
    bored = 0;
    autoShake = 0.7;
  }

  const inv = dt > 0 ? 1 / dt : 0;
  const ax = (globeVel.x - prevVel.x) * inv;
  const ay = (globeVel.y - prevVel.y) * inv;
  const az2 = (globeVel.z - prevVel.z) * inv;
  prevVel.copy(globeVel);
  const jolt = Math.min(40, Math.hypot(ax, ay, az2) * 0.02 + globeVel.length() * 0.25);
  energy += (jolt - energy) * Math.min(1, dt * (jolt > energy ? 12 : 1.2));
  domeUniforms.uEnergy.value = Math.min(1, energy / 8);

  shakenCooldown -= dt;
  if (energy > 5 && shakenCooldown <= 0) {
    shakenCooldown = 7;
    jump = 1;
    say(SHAKEN[shakenIndex++ % SHAKEN.length]!);
  }

  stepMotes(dt, time, ax, ay, az2, energy);

  // Orb, crowd, ronin.
  orb.rotation.y = time * 0.8;
  orb.position.y = 6.9 + 2.75 + Math.sin(time * 1.4) * 0.14;
  orbLight.intensity = 26 + Math.sin(time * 3) * 5 + energy * 5;
  jump = Math.max(0, jump - dt * 0.7);
  for (const f of crowd) {
    const hop = Math.abs(Math.sin(time * 2.2 + f.userData.phase)) * 0.03;
    const leap = jump > 0 ? Math.abs(Math.sin(time * 11 + f.userData.phase)) * 0.3 * jump : 0;
    f.position.y = f.userData.baseY + hop + leap;
  }
  ronin.position.y = ronin.userData.baseY + Math.abs(Math.sin(time * 3)) * 0.04;
  ronin.rotation.y = Math.sin(time * 0.6) * 0.35;

  for (const f of flyers) stepFlyer(f, time, dt);

  // The drain: slime drips all the time, and now and then someone leaves that way.
  for (const d of drips) {
    const u = (d.userData.t = (d.userData.t + dt) % 2.4);
    d.position.copy(DRAIN_MOUTH).addScaledVector(DRAIN_DIR, 0.25);
    d.position.y -= 2.2 * u * u;
    d.visible = d.position.length() < R - 0.4;
  }
  dropTimer -= dt;
  if (dropTimer <= 0 && !dropper.visible) {
    dropTimer = range(6, 10);
    dropper.visible = true;
    dropper.position.copy(DRAIN_MOUTH);
    dropVel.copy(DRAIN_DIR).multiplyScalar(2.4);
  }
  if (dropper.visible) {
    dropVel.y -= 6 * dt;
    dropper.position.addScaledVector(dropVel, dt);
    dropper.rotation.x += dt * 7;
    dropper.rotation.z += dt * 4;
    if (dropper.position.length() > R - 1.1) {
      // Caught by the barrier and blinked back up into the city.
      dropper.visible = false;
      puff.position.copy(dropper.position);
      puffAge = 0;
      addRipple(dropper.position);
    }
  }
  puffAge += dt;
  puff.visible = puffAge < 0.45;
  if (puff.visible) puff.scale.setScalar(0.4 + puffAge * 4);

  // The speech bubble over the ronin, typed out a letter at a time.
  lineAge += dt;
  typed = Math.min(line.length, typed + dt * 26);
  if (lineAge > line.length / 26 + 4.5) {
    lineIndex = (lineIndex + 1) % SPEECH.length;
    say(SPEECH[lineIndex]!);
  }
  ronin.getWorldPosition(speechAnchor);
  speechAnchor.y += 1.1;
  const facingPlaza = Math.cos(az) > -0.15 && elevation > -0.3;
  const sp = speechAnchor.project(camera);
  speechEl.hidden = !facingPlaza;
  if (facingPlaza) {
    speechEl.textContent = line.slice(0, Math.floor(typed));
    speechEl.style.transform = `translate(-50%, -100%) translate(${Math.round((sp.x * 0.5 + 0.5) * viewW)}px, ${Math.round((-sp.y * 0.5 + 0.5) * viewH)}px)`;
  }

};

const frame = (now: number) => {
  step(Math.min(0.05, (now - prevNow) / 1000));
  prevNow = now;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
};

// Start with the mana already in the air.
autoShake = 0.5;
shakenCooldown = 5;
// "#t=20" starts the scene 20 seconds in. Used for taking the preview picture.
const skip = Number(/t=(\d+)/.exec(location.hash)?.[1] ?? 0);
for (let i = 0; i < Math.min(skip, 600) * 30; i++) step(1 / 30);
requestAnimationFrame(frame);
