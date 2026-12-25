import * as T from "three";

// Bosh sahifadagi 3D vitrina. Markazda — neon halqali tagda katta oq yaltiroq plitka (tanlangan servis),
// atrofida — kichikroq, qiya suzib turgan qo‘shni servislar. Fon shaffof: orqadagi to‘lqinlar ko‘rinadi.
// Holat tashqaridan update() bilan beriladi, harakatlar shu yerda silliq hisoblanadi.

export type WorldItem = { key: string; logo: HTMLCanvasElement };
export type WorldGroup = { items: WorldItem[] };
export type WorldState = { cat: number; sel: number[]; pop: number };

const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);

// Qo‘shnilar joylashuvi: d — markazdan nechanchi (manfiy — chapda). [x, y, z, o‘lcham]
const SLOTS: [number, number, number, number][] = [
  [0, 1.8, 0.6, 1.18],
  [2.55, 2.55, -1.2, 0.58],
  [3.15, 1.05, 0.3, 0.64],
  [4.2, 2.0, -2.4, 0],
];
function slot(d: number): [number, number, number, number] {
  const a = Math.min(Math.abs(d), 3);
  const i = Math.floor(a), f = a - i;
  const p = SLOTS[i], q = SLOTS[Math.min(i + 1, 3)];
  const s = Math.sign(d) || 1;
  return [s * (p[0] + (q[0] - p[0]) * f), p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, p[3] + (q[3] - p[3]) * f];
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  return t;
}

/** Ilova ikonkasi shaklidagi (yumaloq burchakli) shakl, [-1, 1] oralig‘ida */
function roundedRect(r: number) {
  const s = new T.Shape();
  const a = -1, b = 1;
  s.moveTo(a + r, a);
  s.lineTo(b - r, a);
  s.quadraticCurveTo(b, a, b, a + r);
  s.lineTo(b, b - r);
  s.quadraticCurveTo(b, b, b - r, b);
  s.lineTo(a + r, b);
  s.quadraticCurveTo(a, b, a, b - r);
  s.lineTo(a, a + r);
  s.quadraticCurveTo(a, a, a + r, a);
  return s;
}

export function createWorld(host: HTMLElement, groups: WorldGroup[], opts: { still: boolean }) {
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.appendChild(canvas);

  const scene = new T.Scene();
  const cam = new T.PerspectiveCamera(40, 1, 0.1, 120);

  // Yaltiroq yuzalar uchun muhit aksi: ko‘k-binafsha yorug‘lik panellari
  {
    const env = new T.Scene();
    env.background = new T.Color("#0b1033");
    const panel = (c: string, k: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) }));
      m.position.set(x, y, z);
      env.add(m);
    };
    panel("#ffffff", 7, 0, 9, 3, 10, 0.3, 3);
    panel("#4f7cff", 6, -9, 3, 2, 0.3, 7, 5);
    panel("#a855f7", 6, 9, 3, 2, 0.3, 7, 5);
    panel("#ffffff", 4, 2, 4, 10, 4, 6, 0.3);
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.04).texture;
    pm.dispose();
  }

  scene.add(new T.HemisphereLight("#c7d2ff", "#1a1050", 0.9));
  const key = new T.DirectionalLight("#ffffff", 1.6);
  key.position.set(1, 8, 9);
  scene.add(key);
  const violet = new T.PointLight("#8b5cf6", 40, 14, 1.5);
  const blue = new T.PointLight("#3b82f6", 40, 14, 1.5);
  scene.add(violet, blue);

  const neon = (c: string, k = 2.6) => new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k * 0.42), toneMapped: false });
  const glowTex = canvasTex(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "#fff");
    r.addColorStop(0.35, "rgba(255,255,255,.35)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const halo = (c: string, o: number, w: number, h: number) =>
    new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map: glowTex, color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false }),
    );

  /* Markaziy tag: to‘q yaltiroq disk, ostida binafsha-pushti neon halqa, ustida ko‘k halqa */
  const stage = new T.Group();
  scene.add(stage);
  const podium = new T.Mesh(
    new T.CylinderGeometry(2.25, 2.4, 0.42, 96),
    new T.MeshPhysicalMaterial({ color: "#141a4a", metalness: 0.6, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 }),
  );
  podium.position.y = 0.21;
  stage.add(podium);
  const podTop = new T.Mesh(
    new T.CylinderGeometry(1.95, 1.95, 0.08, 96),
    new T.MeshPhysicalMaterial({ color: "#2a2f7a", metalness: 0.3, roughness: 0.2, clearcoat: 1, emissive: "#3b3fd0", emissiveIntensity: 0.35 }),
  );
  podTop.position.y = 0.46;
  stage.add(podTop);
  const ringLow = new T.Mesh(new T.TorusGeometry(2.38, 0.05, 12, 140), neon("#d946ef", 3.2));
  ringLow.rotation.x = Math.PI / 2;
  ringLow.position.y = 0.04;
  stage.add(ringLow);
  const ringTop = new T.Mesh(new T.TorusGeometry(1.98, 0.03, 10, 140), neon("#60a5fa", 3));
  ringTop.rotation.x = Math.PI / 2;
  ringTop.position.y = 0.5;
  stage.add(ringTop);
  const floorGlow = halo("#a855f7", 0.55, 9, 9);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.y = 0.01;
  stage.add(floorGlow);
  const topGlow = halo("#3b82f6", 0.5, 4.2, 4.2);
  topGlow.rotation.x = -Math.PI / 2;
  topGlow.position.y = 0.52;
  stage.add(topGlow);
  const backGlow = halo("#6d5dfc", 0.45, 7.5, 7.5);
  backGlow.position.set(0, 2.2, -1.2);
  stage.add(backGlow);

  /* Chang zarralari */
  const pg = new T.BufferGeometry();
  const pa: number[] = [];
  for (let i = 0; i < 260; i++) pa.push(((i * 7.31) % 18) - 9, ((i * 3.77) % 7) + 0.2, ((i * 5.13) % 10) - 7);
  pg.setAttribute("position", new T.Float32BufferAttribute(pa, 3));
  const pts = new T.Points(pg, new T.PointsMaterial({ map: glowTex, color: "#a5b4fc", size: 0.07, transparent: true, opacity: 0.6, blending: T.AdditiveBlending, depthWrite: false }));
  stage.add(pts);

  /* Plitkalar: oldi — logotip, qirralari — oq yaltiroq (lak) */
  const tokenGeo = new T.ExtrudeGeometry(roundedRect(0.5), { depth: 0.42, bevelEnabled: true, bevelSize: 0.13, bevelThickness: 0.16, bevelSegments: 5, curveSegments: 14 });
  tokenGeo.translate(0, 0, -0.21);
  const shell = new T.MeshPhysicalMaterial({ color: "#eef0ff", metalness: 0, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.4, sheenColor: new T.Color("#c4b5fd") });
  const disposables: { dispose(): void }[] = [tokenGeo, glowTex, shell];

  type Slot = { token: T.Group; glow: T.Mesh };
  const zones = groups.map((grp) => {
    const z = new T.Group();
    stage.add(z);
    const slots: Slot[] = grp.items.map((it) => {
      const tex = new T.CanvasTexture(it.logo);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.repeat.set(0.5, 0.5);
      tex.offset.set(0.5, 0.5);
      // Logotip asl ranglarida: yoritish va tone mapping unga ta’sir qilmaydi
      const face = new T.MeshBasicMaterial({ map: tex, toneMapped: false });
      disposables.push(tex, face);
      const token = new T.Group();
      token.add(new T.Mesh(tokenGeo, [face, shell]));
      const glow = halo("#7c6cff", 0, 3.6, 3.6);
      glow.position.z = -0.7;
      token.add(glow);
      z.add(token);
      return { token, glow };
    });
    return { z, slots };
  });

  const live = { cat: 0, sel: groups.map(() => 0), pop: 0, spin: 0 };
  let target: WorldState = { cat: 0, sel: groups.map(() => 0), pop: 0 };
  let lastPop = 0;
  let mx = 0, smx = 0;

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") mx = e.clientX / innerWidth - 0.5;
  };
  addEventListener("pointermove", onMove);

  let W = 1, H = 1;
  const fit = () => {
    W = host.clientWidth;
    H = host.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    renderer.setSize(W, H, false);
    cam.aspect = W / H;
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
    const q = opts.still ? 1 : 1 - Math.exp(-dt * 6);
    if (!opts.still) t += dt;

    live.cat += (target.cat - live.cat) * q * 0.8;
    target.sel.forEach((v, i) => (live.sel[i] += (v - live.sel[i]) * q));
    if (target.pop !== lastPop) {
      lastPop = target.pop;
      live.pop = 1;
      live.spin = Math.PI * 2;
    }
    live.pop *= Math.exp(-dt * 3.2);
    live.spin *= Math.exp(-dt * 3);
    smx += (mx - smx) * 0.06;

    const wide = W / H > 1.05;
    // Katta ekranda vitrina o‘ngda (chapda matn), telefonda markazda
    stage.position.x = wide ? 2.6 : 0;
    stage.scale.setScalar(wide ? 0.95 : 0.62);

    zones.forEach((zone, ci) => {
      const w = ease(cl(1 - Math.abs(ci - live.cat)));
      zone.z.visible = w > 0.01;
      if (!zone.z.visible) return;
      // Bo‘lim almashganda plitkalar tagdan ko‘tarilib chiqadi
      zone.z.position.y = -2.6 * (1 - w);
      zone.z.scale.setScalar(0.6 + 0.4 * w);
      const n = zone.slots.length;
      const sel = live.sel[ci];
      const me = ci === Math.round(live.cat);
      zone.slots.forEach((s, i) => {
        let d = i - sel;
        if (n >= 5) d = ((((d + n / 2) % n) + n) % n) - n / 2;
        const [x, y, z, sc0] = slot(d);
        const near = ease(cl(1 - Math.abs(d)));
        s.token.visible = sc0 > 0.02;
        const bob = Math.sin(t * 1.4 + i * 1.7) * (0.08 + 0.06 * (1 - near));
        s.token.position.set(x, y + bob, z);
        const sc = sc0 * (1 + (me ? live.pop * 0.18 * near : 0));
        s.token.scale.setScalar(Math.max(sc, 0.0001));
        const side = Math.sign(d);
        s.token.rotation.y = -side * 0.5 * (1 - near) + Math.sin(t * 0.9) * 0.18 * near + (me ? live.spin * near : 0);
        s.token.rotation.z = side * 0.12 * (1 - near) + Math.sin(t * 1.1 + i) * 0.02;
        s.token.rotation.x = -0.06 + (1 - near) * 0.08;
        (s.glow.material as T.MeshBasicMaterial).opacity = 0.55 * near * w;
      });
    });

    ringLow.scale.setScalar(1 + live.pop * 0.06 + Math.sin(t * 2) * 0.004);
    (floorGlow.material as T.MeshBasicMaterial).opacity = 0.5 + 0.08 * Math.sin(t * 2.2) + live.pop * 0.3;
    pts.rotation.y = t * 0.03;
    violet.position.set(stage.position.x - 3.5, 3, 3);
    blue.position.set(stage.position.x + 3.5, 2.5, 3);

    const cx = stage.position.x;
    cam.position.set(cx * 0.35 + smx * 1.2, wide ? 3.3 : 3.6, wide ? 11 : 13.5);
    cam.lookAt(cx * 0.35, wide ? 1.9 : 0.15, 0);
    cam.fov = wide ? 40 : 44;
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  };
  raf = requestAnimationFrame(loop);

  return {
    update(s: WorldState) {
      target = s;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      removeEventListener("pointermove", onMove);
      disposables.forEach((d) => d.dispose());
      scene.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
        }
      });
      renderer.dispose();
      canvas.remove();
    },
  };
}

/* ---------- Logotiplarni rasmga aylantirish ---------- */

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

/**
 * Sahifadagi (yashirin) logo elementidan 512px rasm: oq yaltiroq plitka ustida rangli logotip.
 * Rangli plitkali logolarda (masalan, ChatGPT — yashil) belgining o‘zi shu rangda chiziladi.
 */
export async function logoCanvas(el: HTMLElement | null, fallback: { name: string }) {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const bgGrad = g.createLinearGradient(0, 0, S, S);
  bgGrad.addColorStop(0, "#ffffff");
  bgGrad.addColorStop(1, "#e7e9ff");
  g.fillStyle = bgGrad;
  g.fillRect(0, 0, S, S);

  const tile = (el?.querySelector("div") as HTMLElement | null) ?? el;
  const cs = tile ? getComputedStyle(tile) : null;
  const colors: string[] = cs?.backgroundImage.match(/rgba?\([^)]+\)|oklch\([^)]+\)|oklab\([^)]+\)/g) ?? [];
  const bg = cs?.backgroundColor ?? "";
  const tint = colors[0] ?? (!isClear(bg) && !isWhite(bg) ? bg : null);

  const img = el?.querySelector("img");
  const svg = el?.querySelector("svg");
  if (img) {
    const im = await loadImage(img.src);
    if (im) {
      const p = S * 0.17;
      g.drawImage(im, p, p, S - p * 2, S - p * 2);
      return c;
    }
  } else if (svg) {
    const clone = svg.cloneNode(true) as SVGElement;
    const col = tint ?? getComputedStyle(svg).color;
    const ink = isWhite(col) ? "#4f46e5" : col;
    clone.setAttribute("width", String(S));
    clone.setAttribute("height", String(S));
    clone.setAttribute("style", `color:${ink}`);
    if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    // Oq rangda chizilgan qismlar oq plitkada ko‘rinmay qoladi — ularni ham logo rangiga o‘tkazamiz
    clone.querySelectorAll("[stroke='#fff'],[fill='#fff']").forEach((n) => {
      if (n.getAttribute("stroke") === "#fff") n.setAttribute("stroke", ink);
      if (n.getAttribute("fill") === "#fff") n.setAttribute("fill", ink);
    });
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const im = await loadImage(url);
    if (im) {
      const p = S * 0.2;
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
