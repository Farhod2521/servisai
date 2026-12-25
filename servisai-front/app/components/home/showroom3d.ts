import * as T from "three";
import { heroMetrics, isLight, onTheme } from "./metrics";

// Bosh sahifadagi 3D vitrina: servislar podium atrofida to‘liq aylana bo‘ylab yuradi.
// Tanlangani oldinda, podium ustida; qolganlari yonlardan orqaga o‘tib, markaziy plitka ortida yashirinadi.
// Podium yuzasi — dunyo markazi (0,0,0). Ranglar ekran fazosida hisoblanadi (yoritish shu fayldagi shaderda).

export type WorldItem = { key: string; logo: HTMLCanvasElement };
export type WorldGroup = { items: WorldItem[] };
/** sel — har bo‘lim uchun cheksiz butun son: +1 — aylananing keyingi o‘rni */
export type WorldState = { cat: number; sel: number[]; pop: number };

const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const mod = (a: number, n: number) => ((a % n) + n) % n;

// Aylanadagi o‘rinlar: tanlanganidan 0, 1, 2, 3 qadam. [burchak°, balandlik, yarim o‘lcham]
const RING: [number, number, number][] = [
  [0, 1.66, 1.7],
  [72, 0.52, 0.76],
  [128, 1.4, 0.66],
  [180, 1.6, 0.5],
];
const RADIUS = 3.62;

/** Yostiqsimon yumaloq plitka: tekis old yuza, chetlari to‘liq dumaloq */
function tileGeometry() {
  const R = 0.56, D = 0.4, B = 0.2, ARC = 14, BEV = 12;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const outline: [number, number, number, number][] = []; // burchak markazi x,y va normal
  for (let q = 0; q < 4; q++)
    for (let i = 0; i <= ARC; i++) {
      const a = ((q + i / ARC) * Math.PI) / 2;
      const nx = Math.cos(a), ny = Math.sin(a);
      outline.push([(q === 0 || q === 3 ? 1 : -1) * (1 - R), (q < 2 ? 1 : -1) * (1 - R), nx, ny]);
    }
  const N = outline.length;
  const ring = (inset: number, z: number, s: number, c: number) => {
    for (const [ox, oy, nx, ny] of outline) {
      pos.push(ox + nx * (R - inset), oy + ny * (R - inset), z);
      nor.push(nx * s, ny * s, c);
    }
  };
  for (let i = 0; i <= BEV; i++) {
    const a = ((i / BEV) * Math.PI) / 2;
    ring(B * (1 - Math.sin(a)), D - B + B * Math.cos(a), Math.sin(a), Math.cos(a));
  }
  for (let i = 0; i <= BEV; i++) {
    const a = ((1 + i / BEV) * Math.PI) / 2;
    ring(B * (1 - Math.sin(a)), -(D - B) + B * Math.cos(a), Math.sin(a), Math.cos(a));
  }
  const rings = 2 * BEV + 2;
  for (let r = 0; r < rings - 1; r++)
    for (let i = 0; i < N; i++) {
      const a = r * N + i, b = r * N + ((i + 1) % N);
      idx.push(a, a + N, b, b, a + N, b + N);
    }
  // Old va orqa qopqoq
  for (const [r, z] of [[0, 1], [rings - 1, -1]]) {
    const c = pos.length / 3;
    pos.push(0, 0, D * z);
    nor.push(0, 0, z);
    for (let i = 0; i < N; i++) {
      const a = r * N + i, b = r * N + ((i + 1) % N);
      if (z > 0) idx.push(c, a, b);
      else idx.push(c, b, a);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const VERT = /* glsl */ `
varying vec3 vN; varying vec3 vP; varying vec3 vL; varying float vBack;
void main() {
  vL = position; vBack = normal.z;
  vN = normalize(normalMatrix * normal);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  vP = p.xyz;
  gl_Position = projectionMatrix * p;
}`;

// Oq sir ustida neon: chapdan ko‘k, o‘ngdan binafsha, pastdan feruza yorug‘lik
const FRAG = /* glsl */ `
uniform sampler2D map; uniform float dim; uniform float pop; uniform vec3 fog;
varying vec3 vN; varying vec3 vP; varying vec3 vL; varying float vBack;
void main() {
  vec2 uv = vL.xy * 0.5 + 0.5;
  if (vBack < -0.02) uv.x = 1.0 - uv.x;
  vec3 base = texture2D(map, uv).rgb;
  vec3 N = normalize(vN), V = normalize(-vP);
  float lum = dot(base, vec3(0.3, 0.6, 0.1));
  float side = smoothstep(0.12, 0.95, 1.0 - max(dot(N, V), 0.0));

  // Old yuza: yuqoridan yumshoq yorug‘lik, pastga qarab siyohrang soya
  vec3 col = base * mix(vec3(0.88, 0.87, 1.0), vec3(1.0), smoothstep(-1.0, 0.7, vL.y - vL.x * 0.35));

  float r = smoothstep(0.05, 0.9, N.x), l = smoothstep(0.05, 0.9, -N.x);
  float b = smoothstep(0.05, 0.9, -N.y), t = smoothstep(0.05, 0.9, N.y);
  vec3 rim = vec3(0.60, 0.30, 1.0) * r * (1.0 - b * 0.75)
           + vec3(0.24, 0.50, 1.0) * l
           + mix(vec3(0.42, 0.42, 1.0), vec3(0.05, 0.80, 1.0), smoothstep(-0.35, 0.75, N.x)) * b * 1.1
           + vec3(0.86, 0.86, 1.0) * t * 0.85;
  float dark = 1.0 - smoothstep(0.15, 0.6, lum);
  vec3 rimLit = mix(rim, base * 0.6 + rim * 0.45, dark);
  col = mix(col, rimLit, side * 0.92);

  // Yaltirash: chap-yuqoridagi yorug‘lik va qirradagi ingichka nur
  vec3 h1 = normalize(normalize(vec3(-0.55, 0.75, 0.75)) + V);
  col += pow(max(dot(N, h1), 0.0), 70.0) * 0.55 * side;
  vec3 h2 = normalize(normalize(vec3(0.9, -0.25, 0.55)) + V);
  col += vec3(0.75, 0.55, 1.0) * pow(max(dot(N, h2), 0.0), 40.0) * 0.6 * side;
  float fr = pow(1.0 - max(dot(N, V), 0.0), 3.5);
  col += rim * fr * 0.55;

  col = mix(col, fog, dim) + pop * 0.12;
  gl_FragColor = vec4(col, 1.0);
}`;

const PODIUM_SRC = "/podium.webp";

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  return new T.CanvasTexture(c);
}

export function createWorld(host: HTMLElement, groups: WorldGroup[], opts: { still: boolean }) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  // Barcha ranglar tayyor sRGB qiymatida: qo‘shimcha o‘zgartirish kerak emas
  renderer.outputColorSpace = T.LinearSRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.appendChild(canvas);

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(30, 1, 0.1, 60);
  const PITCH = 0.18, DIST = 17;
  const css = (c: string) => new T.Color().setStyle(c, T.LinearSRGBColorSpace);

  const glowTex = canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)");
    r.addColorStop(0.3, "rgba(255,255,255,.45)");
    r.addColorStop(0.65, "rgba(255,255,255,.1)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
  });
  // Orqadagi plitkalar fon rangiga singadi; nurlar yorug‘ fonda qo‘shilmaydi, rang bo‘lib yotadi
  const fog = { value: new T.Color() };
  const glows: T.Material[] = [];
  const plane = new T.PlaneGeometry(1, 1);
  const halo = (parent: T.Object3D, c: string, o: number, x: number, y: number, z: number, w: number, h: number, order = -3) => {
    const m = new T.Mesh(
      plane,
      new T.MeshBasicMaterial({ map: glowTex, color: css(c), transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false }),
    );
    glows.push(m.material);
    m.position.set(x, y, z);
    m.scale.set(w, h, 1);
    m.renderOrder = order;
    parent.add(m);
    return m;
  };

  /* Podiumlar: markaziy va oldingi ikki yon plitka ostidagi yupqa tagliklar (+ poldagi akslari) */
  const ASPECT = 315 / 1079, RIM = 0.31; // rasmdagi ustki ellips markazi balandlikning 31% ida
  const podTex = new T.Texture();
  const refTex = new T.Texture();
  const flats = new T.Group(); // kameraga qaragan tekisliklar
  flats.rotation.x = -PITCH;
  scene.add(flats);
  const flat = (tex: T.Texture, w: number, h: number, x: number, y: number, z: number, o: number, order: number) => {
    const m = new T.Mesh(plane, new T.MeshBasicMaterial({ map: tex, transparent: true, opacity: o, depthWrite: false }));
    m.scale.set(w, h, 1);
    m.position.set(x, y, z);
    m.renderOrder = order;
    m.visible = false;
    flats.add(m);
    return m;
  };
  const PW = 4.9, PH = PW * ASPECT;
  const podium = flat(podTex, PW, PH, 0, -(0.5 - RIM) * PH, 0, 1, -1);
  const bottom = -(1 - RIM) * PH;
  const mirror = flat(refTex, PW * 1.17, PH * 1.15, 0, bottom - PH * 0.42, 0, 0.3, -2);
  const discs = [-1, 1].map((s) => {
    const w = 2.35, h = w * ASPECT * 0.62;
    return flat(podTex, w, h, s * 3.75, -0.36 - (0.5 - RIM) * h, -0.4, 0.8, -1);
  });
  const img = new Image();
  img.onload = () => {
    podTex.image = img;
    podTex.needsUpdate = true;
    const c = document.createElement("canvas");
    c.width = 540;
    c.height = 158;
    const g = c.getContext("2d")!;
    g.filter = "blur(11px)";
    g.translate(0, 158);
    g.scale(1, -1);
    g.drawImage(img, 40, 24, 460, 134);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.filter = "none";
    g.globalCompositeOperation = "destination-in";
    const f = g.createLinearGradient(0, 0, 0, 158);
    f.addColorStop(0, "rgba(0,0,0,.85)");
    f.addColorStop(0.5, "rgba(0,0,0,.3)");
    f.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = f;
    g.fillRect(0, 0, 540, 158);
    refTex.image = c;
    refTex.needsUpdate = true;
    [podium, mirror, ...discs].forEach((m) => (m.visible = true));
  };
  img.src = PODIUM_SRC;

  const under = halo(flats, "#7c3aed", 0.6, 0, -0.75, -0.3, 7.2, 2);
  const backL = halo(flats, "#4a46ff", 0.62, -0.9, 1.6, -1.6, 5.4, 5.6);
  const backR = halo(flats, "#8b3dff", 0.5, 1.2, 1.7, -1.6, 4.8, 5.4);
  // Poldagi yorug‘lik izlari
  halo(flats, "#7d74ff", 0.62, -0.95, -1.75, -0.2, 1.9, 2.7);
  halo(flats, "#1e8bff", 0.62, 1.05, -1.75, -0.2, 1.7, 2.4);
  halo(flats, "#8fa2ff", 0.45, -3.4, -1.1, -0.2, 1.8, 2.3);
  halo(flats, "#8fa2ff", 0.45, 3.4, -1.1, -0.2, 1.8, 2.3);

  /* Chang zarralari */
  const pg = new T.BufferGeometry();
  const pa: number[] = [];
  for (let i = 0; i < 90; i++) pa.push(((i * 7.31) % 11) - 5.5, ((i * 3.77) % 6) - 0.6, ((i * 5.13) % 6) - 4);
  pg.setAttribute("position", new T.Float32BufferAttribute(pa, 3));
  const pts = new T.Points(
    pg,
    new T.PointsMaterial({ map: glowTex, color: css("#8ea6ff"), size: 0.06, transparent: true, opacity: 0.55, blending: T.AdditiveBlending, depthWrite: false }),
  );
  scene.add(pts);
  glows.push(pts.material);

  /* Plitkalar */
  const geo = tileGeometry();
  const textures: T.Texture[] = [];
  type Tile = { token: T.Group; mat: T.ShaderMaterial; glow: T.Mesh };
  const zones = groups.map((grp) => {
    const z = new T.Group();
    scene.add(z);
    const texs = grp.items.map((it) => {
      const tex = new T.CanvasTexture(it.logo);
      tex.anisotropy = 8;
      textures.push(tex);
      return tex;
    });
    // Aylana to‘liq ko‘rinishi uchun kamida 6 ta plitka kerak: kam bo‘lsa servislar takrorlanadi
    const n = texs.length;
    const total = n === 1 ? 1 : n * Math.ceil(6 / n);
    const tiles: Tile[] = Array.from({ length: total }, (_, i) => {
      const mat = new T.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: { map: { value: texs[i % n] }, fog, dim: { value: 0 }, pop: { value: 0 } },
      });
      const token = new T.Group();
      token.add(new T.Mesh(geo, mat));
      z.add(token);
      const glow = halo(z, i % 2 ? "#8b5cf6" : "#4f7cff", 0, 0, 0, 0, 1, 1, -2);
      return { token, mat, glow };
    });
    return { z, tiles };
  });

  const paint = () => {
    const light = isLight();
    if (light) fog.value.setRGB(0.88, 0.9, 1);
    else fog.value.setRGB(0.05, 0.07, 0.24);
    glows.forEach((m) => {
      m.blending = light ? T.NormalBlending : T.AdditiveBlending;
      m.needsUpdate = true;
    });
  };
  paint();
  const offTheme = onTheme(paint);

  const live = { cat: 0, sel: groups.map(() => 0), pop: 0, spin: 0 };
  let target: WorldState = { cat: 0, sel: groups.map(() => 0), pop: 0 };
  let first = true, lastPop = 0, mx = 0, my = 0, smx = 0, smy = 0;

  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || opts.still) return;
    mx = e.clientX / innerWidth - 0.5;
    my = e.clientY / innerHeight - 0.5;
  };
  addEventListener("pointermove", onMove);

  const fit = () => {
    const W = Math.max(1, host.clientWidth), H = Math.max(1, host.clientHeight);
    const m = heroMetrics(W, H);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    renderer.setSize(W, H, false);
    cam.aspect = W / H;
    cam.fov = (2 * Math.atan(H / m.u / 2 / DIST) * 180) / Math.PI;
    // Podium markazi aynan (cx, sy) pikselga tushadi
    cam.setViewOffset(W, H, W / 2 - m.cx, H / 2 - m.sy, W, H);
    cam.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  fit();

  let visible = true;
  const io = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
  io.observe(host);

  let raf = 0, last = performance.now(), t = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible) return;
    const q = opts.still ? 1 : 1 - Math.exp(-dt * 4.2);
    if (!opts.still) t += dt;

    live.cat += (target.cat - live.cat) * (opts.still ? 1 : Math.min(1, q * 1.4));
    target.sel.forEach((v, i) => (live.sel[i] += (v - live.sel[i]) * q));
    if (target.pop !== lastPop) {
      lastPop = target.pop;
      if (!opts.still) {
        live.pop = 1;
        live.spin = Math.PI * 2;
      }
    }
    live.pop *= Math.exp(-dt * 3.2);
    live.spin *= Math.exp(-dt * 3);
    smx += (mx - smx) * 0.06;
    smy += (my - smy) * 0.06;

    zones.forEach((zone, ci) => {
      const w = ease(cl(1 - Math.abs(ci - live.cat)));
      zone.z.visible = w > 0.01;
      if (!zone.z.visible) return;
      // Bo‘lim almashganda aylana markazdan yoyilib chiqadi
      const spread = 0.35 + 0.65 * w;
      const total = zone.tiles.length;
      zone.tiles.forEach((s, i) => {
        const d = mod(i - live.sel[ci] + total / 2, total) - total / 2;
        const ad = Math.abs(d), sg = Math.sign(d) || 1;
        s.token.visible = s.glow.visible = ad < 3;
        if (ad >= 3) return;
        const k = Math.floor(ad), f = ad - k;
        const p = RING[k], n = RING[k + 1];
        const ang = ((p[0] + (n[0] - p[0]) * f) * Math.PI) / 180;
        const fe = ease(f);
        const near = ease(cl(1 - ad)), back = ease(cl(ad - 1));
        const bob = Math.sin(t * 1.3 + i * 1.7) * (0.035 + 0.035 * (1 - near));
        const x = sg * RADIUS * Math.sin(ang) * spread;
        const y = p[1] + (n[1] - p[1]) * fe + bob - 1.2 * (1 - w);
        const z = 2 * Math.cos(ang) - 1.2 * near - 0.6;
        const size = (p[2] + (n[2] - p[2]) * fe) * w * (1 + live.pop * 0.12 * near);
        s.token.position.set(x, y, z);
        s.token.scale.setScalar(Math.max(size, 0.0001));
        s.token.rotation.set(
          -0.2 + 0.06 * (1 - near) + smy * 0.16,
          (-0.4 + Math.sin(t * 0.7) * 0.09 + live.spin) * near - sg * 0.46 * (1 - near) + smx * 0.35,
          0.035 * near - sg * 0.09 * (1 - near) + Math.sin(t * 0.9 + i) * 0.015,
        );
        s.mat.uniforms.dim.value = 0.3 * back + 0.4 * (1 - w);
        s.mat.uniforms.pop.value = live.pop * near;
        s.glow.position.set(x, y, z - 0.5);
        s.glow.scale.setScalar(size * 3.3);
        (s.glow.material as T.MeshBasicMaterial).opacity = (0.34 + 0.3 * near - 0.16 * back) * w;
      });
    });

    const breath = Math.sin(t * 1.6);
    podium.scale.set(PW * (1 + live.pop * 0.03), PH * (1 + live.pop * 0.03), 1);
    (under.material as T.MeshBasicMaterial).opacity = 0.55 + 0.07 * breath + live.pop * 0.3;
    (backL.material as T.MeshBasicMaterial).opacity = 0.6 + 0.05 * breath;
    (backR.material as T.MeshBasicMaterial).opacity = 0.48 - 0.05 * breath;
    pts.rotation.y = Math.sin(t * 0.08) * 0.4;

    cam.position.set(smx * 0.7, DIST * Math.sin(PITCH), DIST * Math.cos(PITCH));
    cam.lookAt(0, 0, 0);
    renderer.render(scene, cam);
  };
  raf = requestAnimationFrame(loop);

  return {
    update(s: WorldState) {
      target = s;
      if (first) {
        first = false;
        lastPop = s.pop;
        live.cat = s.cat;
        live.sel = [...s.sel];
      }
    },
    dispose() {
      cancelAnimationFrame(raf);
      img.onload = null;
      ro.disconnect();
      io.disconnect();
      offTheme();
      removeEventListener("pointermove", onMove);
      [glowTex, podTex, refTex, ...textures].forEach((x) => x.dispose());
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) {
          o.geometry.dispose();
          (o.material as T.Material).dispose();
        }
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}

/* ---------- Logotiplarni plitka yuzasiga aylantirish ---------- */

const loadImage = (src: string) =>
  new Promise<HTMLImageElement | null>((res) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });

const isClear = (c: string | undefined) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
const isWhite = (c: string) => /^rgba?\(255, 255, 255(, 1)?\)$/.test(c);
const NIGHT = "#0d1230";
const S = 512;

function white(g: CanvasRenderingContext2D) {
  const w = g.createLinearGradient(0, 0, S, S);
  w.addColorStop(0, "#ffffff");
  w.addColorStop(1, "#f1f1ff");
  g.fillStyle = w;
  g.fillRect(0, 0, S, S);
}

/**
 * Brend ikonkasini plitkaga moslash. Ikonka foni aniqlanadi:
 *  - to‘q fon + rangli belgi → fon olib tashlanadi, belgi oq plitkada;
 *  - to‘q fon + oq/kulrang belgi (ChatGPT, CapCut) → butun plitka to‘q;
 *  - oq yoki rangli tekis fon → plitkaning o‘zi shu rangda;
 *  - fonsiz belgi → oq plitkada; murakkab fon → ikonka plitkani to‘liq qoplaydi.
 */
function drawIcon(g: CanvasRenderingContext2D, im: HTMLImageElement) {
  const M = 384;
  const c = document.createElement("canvas");
  c.width = c.height = M;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  const iw = im.naturalWidth || M, ih = im.naturalHeight || M, k = M / Math.max(iw, ih);
  x.drawImage(im, (M - iw * k) / 2, (M - ih * k) / 2, iw * k, ih * k);
  const data = x.getImageData(0, 0, M, M);
  const a = data.data;
  let x0 = M, y0 = M, x1 = -1, y1 = -1;
  for (let j = 0; j < M; j++)
    for (let i = 0; i < M; i++)
      if (a[(j * M + i) * 4 + 3] > 128) {
        if (i < x0) x0 = i;
        if (i > x1) x1 = i;
        if (j < y0) y0 = j;
        if (j > y1) y1 = j;
      }
  if (x1 < 0) return false;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // box — logotip bo‘yi plitkaning qancha qismini egallashi
  const place = (box: number) => {
    const z = (S * box) / Math.max(bw, bh);
    g.drawImage(c, x0, y0, bw, bh, (S - bw * z) / 2, (S - bh * z) / 2, bw * z, bh * z);
  };

  // Chetga yaqin nuqtalardan fon rangi
  const probe: number[][] = [];
  for (const e of [0.06, 0.94])
    for (const p of [0.3, 0.4, 0.5, 0.6, 0.7])
      for (const [px, py] of [[p, e], [e, p]]) {
        const o = (Math.round(y0 + py * (bh - 1)) * M + Math.round(x0 + px * (bw - 1))) * 4;
        probe.push([a[o], a[o + 1], a[o + 2], a[o + 3]]);
      }
  if (probe.filter((p) => p[3] < 128).length > 6) {
    white(g);
    place(0.66);
    return true;
  }
  const med = [0, 1, 2].map((ch) => probe.map((p) => p[ch]).sort((m, n) => m - n)[probe.length >> 1]);
  const dist = (r: number, gr: number, b: number) => Math.max(Math.abs(r - med[0]), Math.abs(gr - med[1]), Math.abs(b - med[2]));
  const uniform = probe.filter((p) => dist(p[0], p[1], p[2]) < 26).length >= 16;
  const hi = Math.max(...med), lo = Math.min(...med);

  if (!uniform) {
    g.filter = "blur(26px)";
    place(1.35);
    g.filter = "none";
    place(1.02);
    return true;
  }
  if (hi < 70 && hi - lo < 34) {
    // To‘q fonni kesib olamiz
    // Belgi fonga yaqin rangda bo‘lsa (Grok), kesish chegarasi ham shunga yarasha past
    const inner: number[] = [];
    for (let j = Math.round(y0 + bh * 0.1); j < y1 - bh * 0.1; j += 3)
      for (let i = Math.round(x0 + bw * 0.1); i < x1 - bw * 0.1; i += 3) {
        const o = (j * M + i) * 4;
        inner.push(dist(a[o], a[o + 1], a[o + 2]));
      }
    inner.sort((m, n) => n - m);
    const peak = inner[Math.floor(inner.length * 0.03)] ?? 255;
    const from = peak < 90 ? 7 : 14, ramp = cl(peak * 0.7 - from, 10, 70);
    let ink = 0, vivid = 0;
    for (let j = 0; j < M; j++)
      for (let i = 0; i < M; i++) {
        const o = (j * M + i) * 4;
        const edge = i < x0 + bw * 0.045 || i > x1 - bw * 0.045 || j < y0 + bh * 0.045 || j > y1 - bh * 0.045;
        const al = edge ? 0 : cl((dist(a[o], a[o + 1], a[o + 2]) - from) / ramp) * (a[o + 3] / 255);
        if (al > 0)
          for (let ch = 0; ch < 3; ch++) a[o + ch] = cl((a[o + ch] - med[ch] * (1 - al)) / al, 0, 255);
        a[o + 3] = al * 255;
        if (al > 0.5) {
          ink++;
          if (Math.max(a[o], a[o + 1], a[o + 2]) - Math.min(a[o], a[o + 1], a[o + 2]) > 70) vivid++;
        }
      }
    const colourful = ink > 200 && vivid / ink > 0.4;
    if (!colourful) {
      // Xira kulrang belgini (masalan, Grok) oqqa yaqinlashtiramiz
      const hist = new Array(256).fill(0);
      for (let o = 0; o < a.length; o += 4) if (a[o + 3] > 128) hist[Math.max(a[o], a[o + 1], a[o + 2])]++;
      let top = 255;
      for (let sum = 0; top > 60 && (sum += hist[top]) < ink * 0.1; ) top--;
      const boost = Math.max(1, 238 / top);
      for (let o = 0; o < a.length; o++) if (o % 4 !== 3) a[o] = Math.min(255, a[o] * boost);
    }
    x.putImageData(data, 0, 0);
    if (colourful) white(g);
    else {
      g.fillStyle = NIGHT;
      g.fillRect(0, 0, S, S);
    }
    place(0.98);
    return true;
  }
  if (lo > 225) white(g);
  else {
    g.fillStyle = `rgb(${med.join(",")})`;
    g.fillRect(0, 0, S, S);
  }
  place(0.94);
  return true;
}

/** Sahifadagi (yashirin) logo elementidan 512px plitka yuzasi */
export async function logoCanvas(el: HTMLElement | null, fallback: { name: string }) {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  white(g);

  const tile = (el?.querySelector("div") as HTMLElement | null) ?? el;
  const cs = tile ? getComputedStyle(tile) : null;
  const colors: string[] = cs?.backgroundImage.match(/rgba?\([^)]+\)|oklch\([^)]+\)|oklab\([^)]+\)/g) ?? [];
  const bg = cs?.backgroundColor ?? "";
  const tint = colors[0] ?? (!isClear(bg) && !isWhite(bg) ? bg : null);

  const img = el?.querySelector("img");
  const svg = el?.querySelector("svg");
  if (img) {
    const im = await loadImage(img.src);
    try {
      if (im && drawIcon(g, im)) return c;
    } catch {
      // Boshqa saytdagi rasm piksellarini o‘qib bo‘lmadi — harf chizamiz
    }
    white(g);
  } else if (svg) {
    const clone = svg.cloneNode(true) as SVGElement;
    const col = tint ?? getComputedStyle(svg).color;
    const ink = isWhite(col) ? "#4f46e5" : col;
    clone.setAttribute("width", String(S));
    clone.setAttribute("height", String(S));
    clone.setAttribute("style", `color:${ink}`);
    if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    // Oq rangda chizilgan qismlar oq plitkada ko‘rinmay qoladi — ularni ham logo rangiga o‘tkazamiz
    [clone, ...clone.querySelectorAll("[stroke='#fff'],[fill='#fff']")].forEach((n) => {
      if (n.getAttribute("stroke") === "#fff") n.setAttribute("stroke", ink);
      if (n.getAttribute("fill") === "#fff") n.setAttribute("fill", ink);
    });
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const im = await loadImage(url);
    if (im) {
      const p = S * 0.18;
      g.drawImage(im, p, p, S - p * 2, S - p * 2);
      return c;
    }
  }
  // Harf: logo yo‘q yoki yuklanmadi
  const tg = g.createLinearGradient(S * 0.25, S * 0.2, S * 0.75, S * 0.8);
  tg.addColorStop(0, tint ?? "#4f7cff");
  tg.addColorStop(1, "#7c3aed");
  g.fillStyle = tg;
  g.font = "800 280px Poppins, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText((fallback.name.trim()[0] ?? "?").toUpperCase(), S / 2, S / 2 + 14);
  return c;
}
