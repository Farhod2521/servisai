import * as T from "three";

// Bosh sahifadagi 3D vitrina: har bir bo‘lim — aylanma vitrina, servislar chrom tagliklarda.
// Tanlangan servis oldinga chiqadi, ko‘tariladi va aylanadi. Holat tashqaridan update() bilan beriladi,
// harakatlar esa shu yerda silliq (vaqtga bog‘liq) hisoblanadi.

export type WorldItem = { key: string; logo: HTMLCanvasElement };
export type WorldGroup = { color: string; items: WorldItem[] };
export type WorldState = { cat: number; sel: number[]; pop: number };

const R = 6.2; // vitrina radiusi
const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);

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
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = T.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.prepend(canvas);

  const scene = new T.Scene();
  scene.background = new T.Color("#030925");
  scene.fog = new T.Fog("#040c33", 14, 40);
  const cam = new T.PerspectiveCamera(42, 1, 0.1, 120);

  // Chrom yuzalar uchun muhit aksi: yorqin panellardan iborat kichik sahna
  {
    const env = new T.Scene();
    env.background = new T.Color("#0a1238");
    const panel = (c: string, k: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) }));
      m.position.set(x, y, z);
      env.add(m);
    };
    panel("#ffffff", 9, 0, 9, 3, 10, 0.3, 2.5);
    panel("#3aa0ff", 7, -9, 3, 2, 0.3, 7, 5);
    panel("#8a4bff", 7, 9, 3, 2, 0.3, 7, 5);
    panel("#ffffff", 5, 3, 4, 10, 1.2, 7, 0.3);
    panel("#ffd21f", 3, -4, 2, 10, 0.7, 9, 0.3);
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.03).texture;
    pm.dispose();
  }

  scene.add(new T.HemisphereLight("#9ec0ff", "#0a0f3a", 0.6));
  const key = new T.SpotLight("#ffffff", 160, 24, 0.55, 0.7, 1.6);
  key.position.set(1.5, 9, 7);
  scene.add(key, key.target);
  const rim = new T.PointLight("#22d3ee", 50, 16, 1.6);
  rim.position.set(0, 2.2, 3.2);
  scene.add(rim);

  const chrome = new T.MeshStandardMaterial({ color: "#dfe6f0", metalness: 1, roughness: 0.16 });
  const steel = new T.MeshStandardMaterial({ color: "#7f8db3", metalness: 0.9, roughness: 0.38 });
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
      new T.MeshBasicMaterial({ map: glowTex, color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, fog: false }),
    );

  /* Pol: to‘q metall, neon to‘r chiziqlari */
  const floorTex = canvasTex(512, 512, (g, w) => {
    g.fillStyle = "#07103a";
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? "150,180,255" : "0,0,20"},${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * w, 2 + Math.random() * 24, 1.5);
    }
    g.strokeStyle = "rgba(120,170,255,.30)";
    g.lineWidth = 2;
    g.strokeRect(0, 0, w, w);
  });
  floorTex.wrapS = floorTex.wrapT = T.RepeatWrapping;
  floorTex.repeat.set(14, 14);
  const floor = new T.Mesh(new T.CircleGeometry(40, 64), new T.MeshStandardMaterial({ map: floorTex, metalness: 0.55, roughness: 0.32 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  /* Orqa fon: yarim doira bo‘ylab neon ustunlar va tepada ark */
  const arch = new T.Group();
  scene.add(arch);
  const archBars: T.MeshBasicMaterial[] = [];
  for (let i = -7; i <= 7; i++) {
    const a = (i / 7) * 1.25;
    const x = Math.sin(a) * 15, z = -Math.cos(a) * 15 - 2;
    const m = neon("#22d3ee", 2.4);
    archBars.push(m);
    const bar = new T.Mesh(new T.BoxGeometry(0.14, 9, 0.14), m);
    bar.position.set(x, 4.5, z);
    arch.add(bar);
    const h = halo("#22d3ee", 0.35, 2.6, 11);
    h.position.set(x, 4.5, z + 0.1);
    h.lookAt(0, 4.5, 8);
    arch.add(h);
  }
  const bigRing = new T.Mesh(new T.TorusGeometry(5.2, 0.05, 10, 120), neon("#22d3ee", 3));
  bigRing.position.set(0, 4.2, -6.5);
  scene.add(bigRing);
  const ringHalo = halo("#22d3ee", 0.25, 16, 16);
  ringHalo.position.set(0, 4.2, -6.6);
  scene.add(ringHalo);

  /* Chang zarralari */
  const pg = new T.BufferGeometry();
  const pa: number[] = [];
  for (let i = 0; i < 500; i++) pa.push(((i * 7.31) % 30) - 15, ((i * 3.77) % 9) + 0.4, ((i * 5.13) % 16) - 10);
  pg.setAttribute("position", new T.Float32BufferAttribute(pa, 3));
  const pts = new T.Points(pg, new T.PointsMaterial({ map: glowTex, color: "#9fc2ff", size: 0.09, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }));
  scene.add(pts);

  /* Servis tokenlari: oldi — logotip, yon tomonlari — chrom */
  const tokenGeo = new T.ExtrudeGeometry(roundedRect(0.42), { depth: 0.34, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.09, bevelSegments: 3, curveSegments: 12 });
  tokenGeo.translate(0, 0, -0.17);
  const baseGeo = new T.CylinderGeometry(1.05, 1.2, 0.22, 48);
  const postGeo = new T.CylinderGeometry(0.3, 0.3, 1, 24);
  const topGeo = new T.CylinderGeometry(1.1, 1.1, 0.12, 48);
  const ringGeo = new T.TorusGeometry(1.3, 0.04, 10, 64);
  const disposables: { dispose(): void }[] = [tokenGeo, baseGeo, postGeo, topGeo, ringGeo, floorTex, glowTex];

  type Slot = { g: T.Group; post: T.Mesh; top: T.Mesh; token: T.Group; ring: T.Mesh; glow: T.Mesh };
  const zones = groups.map((grp) => {
    const z = new T.Group();
    scene.add(z);
    const slots: Slot[] = grp.items.map((it) => {
      const g = new T.Group();
      const base = new T.Mesh(baseGeo, chrome);
      base.position.y = 0.11;
      g.add(base);
      const post = new T.Mesh(postGeo, steel);
      g.add(post);
      const top = new T.Mesh(topGeo, chrome);
      g.add(top);
      const ring = new T.Mesh(ringGeo, neon(grp.color, 3));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.26;
      g.add(ring);
      const tex = new T.CanvasTexture(it.logo);
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = 8;
      tex.repeat.set(0.5, 0.5);
      tex.offset.set(0.5, 0.5);
      disposables.push(tex);
      // Logotip asl ranglarida ko‘rinsin: yoritish va tone mapping unga ta’sir qilmaydi
      const face = new T.MeshBasicMaterial({ map: tex, toneMapped: false });
      disposables.push(face);
      const mesh = new T.Mesh(tokenGeo, [face, chrome]);
      const token = new T.Group();
      token.add(mesh);
      g.add(token);
      const glow = halo(grp.color, 0, 4.4, 4.4);
      glow.position.z = -0.6;
      g.add(glow);
      z.add(g);
      return { g, post, top, token, ring, glow };
    });
    return { z, slots, color: new T.Color(grp.color) };
  });

  // Ichki (silliq) holat
  const live = { cat: 0, sel: groups.map(() => 0), pop: 0, spin: 0 };
  let target: WorldState = { cat: 0, sel: groups.map(() => 0), pop: 0 };
  let lastPop = 0;
  let mx = 0, smx = 0;
  const arcColor = new T.Color("#22d3ee");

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
    zones.forEach((zone, ci) => {
      const w = ease(cl(1 - Math.abs(ci - live.cat)));
      zone.z.visible = w > 0.01;
      if (!zone.z.visible) return;
      // Bo‘lim almashganda eskisi polga botadi, yangisi ko‘tariladi
      zone.z.position.y = -5 * (1 - w);
      zone.z.position.x = wide ? 2.2 : 0;
      const n = zone.slots.length;
      const step = Math.min((Math.PI * 2) / Math.max(n, 1), 0.62);
      const sel = live.sel[ci];
      zone.slots.forEach((s, i) => {
        let d = i - sel;
        // Aylana: eng qisqa yo‘l bilan
        if (n * step >= Math.PI * 2 - 0.01) d = ((((d + n / 2) % n) + n) % n) - n / 2;
        const a = d * step;
        s.g.visible = Math.abs(a) < 1.9;
        s.g.position.set(Math.sin(a) * R, 0, -R + Math.cos(a) * R);
        s.g.rotation.y = -a * 0.6;
        const near = ease(cl(1 - Math.abs(d)));
        const lift = 0.05 + near * 1.05;
        s.post.position.y = 0.2 + lift / 2;
        s.post.scale.y = lift;
        s.top.position.y = 0.26 + lift;
        const me = ci === Math.round(live.cat);
        const sc = 0.72 + 0.48 * near + (me ? live.pop * 0.22 * near : 0);
        s.token.scale.setScalar(sc);
        s.token.position.y = 0.3 + lift + 1.1 * sc + Math.sin(t * 1.7 + i) * 0.06 * near;
        s.token.rotation.y = d * -0.5 + Math.sin(t * 1.2) * 0.3 * near + (me ? live.spin * near : 0);
        s.token.rotation.x = -0.08 + Math.sin(t * 1.1 + i) * 0.03;
        s.ring.position.y = 0.26 + lift;
        s.ring.scale.setScalar(1 + (me ? live.pop * 1.2 * near : 0));
        (s.glow.material as T.MeshBasicMaterial).opacity = 0.5 * near * w;
        s.glow.position.y = s.token.position.y;
      });
    });

    // Rang: joriy bo‘lim rangiga silliq o‘tadi
    const cur = zones[Math.round(cl(live.cat, 0, zones.length - 1))];
    if (cur) arcColor.lerp(cur.color, 0.06);
    rim.color.copy(arcColor);
    archBars.forEach((m) => m.color.copy(arcColor).multiplyScalar(1.0));
    (bigRing.material as T.MeshBasicMaterial).color.copy(arcColor).multiplyScalar(1.26);
    (ringHalo.material as T.MeshBasicMaterial).color.copy(arcColor);
    bigRing.rotation.z = t * 0.15;
    bigRing.scale.setScalar(1 + live.pop * 0.08);
    pts.position.y = Math.sin(t * 0.3) * 0.3;

    const cx = wide ? 2.2 : 0;
    key.target.position.set(cx, 2.4, 0);
    key.position.set(cx + 1.5, 9, 7);
    rim.position.set(cx, 2.4, 3.2);
    cam.position.set(cx + smx * 1.4 - (wide ? 2.6 : 0), wide ? 3.4 : 3.2, wide ? 10.2 : 12.4);
    cam.lookAt(cx - (wide ? 2.6 : 0), wide ? 2.6 : 2.2, 0);
    cam.fov = wide ? 42 : 46;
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
        if (o instanceof T.Mesh) {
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

/** Sahifadagi (yashirin) logo elementidan 512px rasm: fon gradienti + svg / rasm / harf */
export async function logoCanvas(el: HTMLElement | null, fallback: { name: string; color: string }) {
  const S = 512;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const tile = (el?.querySelector("div") as HTMLElement | null) ?? el;
  const cs = tile ? getComputedStyle(tile) : null;
  const colors: string[] = cs?.backgroundImage.match(/rgba?\([^)]+\)|oklch\([^)]+\)|oklab\([^)]+\)/g) ?? [];
  const bg = cs?.backgroundColor;
  if (colors.length >= 2) {
    const l = g.createLinearGradient(0, 0, S, S);
    l.addColorStop(0, colors[0]!);
    l.addColorStop(1, colors[colors.length - 1]!);
    g.fillStyle = l;
  } else if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") {
    g.fillStyle = bg;
  } else {
    g.fillStyle = "#ffffff";
  }
  g.fillRect(0, 0, S, S);

  const img = el?.querySelector("img");
  const svg = el?.querySelector("svg");
  const pad = img && /\/api\/media\/brands\//.test(img.getAttribute("src") ?? "") ? 0 : S * 0.16;
  if (img) {
    const im = await loadImage(img.src);
    if (im) {
      g.drawImage(im, pad, pad, S - pad * 2, S - pad * 2);
      return c;
    }
  } else if (svg) {
    const clone = svg.cloneNode(true) as SVGElement;
    const col = getComputedStyle(svg).color;
    clone.setAttribute("width", String(S));
    clone.setAttribute("height", String(S));
    clone.setAttribute("style", `color:${col}`);
    if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(clone));
    const im = await loadImage(url);
    if (im) {
      const p = S * 0.2;
      g.drawImage(im, p, p, S - p * 2, S - p * 2);
      return c;
    }
  }
  // Harf (logo yo‘q yoki yuklanmadi)
  if (!colors.length && (!bg || bg === "rgba(0, 0, 0, 0)")) {
    const l = g.createLinearGradient(0, 0, S, S);
    l.addColorStop(0, fallback.color);
    l.addColorStop(1, "#1d2a8a");
    g.fillStyle = l;
    g.fillRect(0, 0, S, S);
  }
  g.fillStyle = "#fff";
  g.font = "800 260px Poppins, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText((fallback.name.trim()[0] ?? "?").toUpperCase(), S / 2, S / 2 + 12);
  return c;
}
