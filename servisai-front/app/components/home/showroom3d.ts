import * as T from "three";

// Bosh sahifadagi 3D ombor (“ServisAI ombori.html” sahnasi asosida). Har bo‘lim — alohida zona: konveyer ustida
// xrom tagliklar, orqada qutili stellajlar, neon ramka va bo‘lim yozuvi. Kirishda rolik eshik ko‘tariladi.
// Holat tashqaridan update() bilan beriladi, harakatlar shu yerda silliq hisoblanadi.

export type WorldItem = { key: string; logo: HTMLCanvasElement };
export type WorldGroup = { label: string; color: string; items: WorldItem[] };
export type WorldState = { cat: number; sel: number[]; pop: number };

const GAP = 34; // zonalar orasi
const SP = 3.5; // konveyerdagi servislar orasi
const INTRO = 3.2; // eshik ochilishi, soniya
const cl = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const cubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
let introShown = false; // sahifalar orasida qaytilganda eshik qayta yopilmaydi

type G2 = CanvasRenderingContext2D;
function canvasTex(w: number, h: number, draw: (g: G2, w: number, h: number) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Yumaloq burchakli kvadrat, [-1, 1] oralig‘ida */
function roundedRect(r: number) {
  const s = new T.Shape();
  s.moveTo(-1 + r, -1);
  s.lineTo(1 - r, -1);
  s.quadraticCurveTo(1, -1, 1, -1 + r);
  s.lineTo(1, 1 - r);
  s.quadraticCurveTo(1, 1, 1 - r, 1);
  s.lineTo(-1 + r, 1);
  s.quadraticCurveTo(-1, 1, -1, 1 - r);
  s.lineTo(-1, -1 + r);
  s.quadraticCurveTo(-1, -1, -1 + r, -1);
  return s;
}

export async function createWorld(host: HTMLElement, groups: WorldGroup[], opts: { still: boolean; font: string }) {
  const [emblem, robot] = await Promise.all([loadImage("/ombor-servisai.webp"), loadImage("/ombor-robot.webp")]);
  const N = groups.length;
  const colorOf = (i: number) => groups[cl(i, 0, N - 1)].color;

  const R = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  R.toneMapping = T.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.12;
  const canvas = R.domElement;
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  host.prepend(canvas);

  const S = new T.Scene();
  S.background = new T.Color("#030925");
  S.fog = new T.Fog("#040c33", 15, 46);
  const cam = new T.PerspectiveCamera(46, 1, 0.1, 120);
  const trash: { dispose(): void }[] = [];

  /* Xrom yuzalar uchun muhit aksi */
  {
    const e = new T.Scene();
    e.background = new T.Color("#0a1238");
    const b = (c: string, k: number, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) }));
      m.position.set(x, y, z);
      e.add(m);
    };
    b("#ffffff", 9, 0, 9, 3, 10, 0.3, 2.5);
    b("#3aa0ff", 7, -9, 3, 2, 0.3, 7, 5);
    b("#8a4bff", 7, 9, 3, 2, 0.3, 7, 5);
    b("#ffffff", 5, 3, 4, 10, 1.2, 7, 0.3);
    b("#ffffff", 3, -4, 2, 10, 0.7, 9, 0.3);
    b("#0b1a55", 1, 0, -6, 0, 20, 0.5, 20);
    const pm = new T.PMREMGenerator(R);
    S.environment = pm.fromScene(e, 0.03).texture;
    trash.push(S.environment);
    pm.dispose();
  }

  S.add(new T.HemisphereLight("#9ec0ff", "#0a0f3a", 0.7));
  const key = new T.SpotLight("#ffffff", 170, 26, 0.62, 0.7, 1.6);
  S.add(key, key.target);
  const rim = new T.PointLight("#22d3ee", 60, 16, 1.6);
  S.add(rim);

  const chrome = new T.MeshStandardMaterial({ color: "#dfe6f0", metalness: 1, roughness: 0.16 });
  const steel = new T.MeshStandardMaterial({ color: "#7f8db3", metalness: 0.9, roughness: 0.38 });
  const dark = new T.MeshStandardMaterial({ color: "#0c1645", metalness: 0.55, roughness: 0.5 });
  const neon = (c: string, k = 2.6) => new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k * 0.42), toneMapped: false });
  const put = <O extends T.Object3D>(o: O, x: number, y: number, z: number, p: T.Object3D = S) => {
    o.position.set(x, y, z);
    p.add(o);
    return o;
  };
  const box = (w: number, h: number, d: number, m: T.Material, x: number, y: number, z: number, p: T.Object3D = S) =>
    put(new T.Mesh(new T.BoxGeometry(w, h, d), m), x, y, z, p);

  const glowTex = canvasTex(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "#fff");
    r.addColorStop(0.35, "rgba(255,255,255,.35)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  const halo = (c: string, o: number, w: number, h: number, x: number, y: number, z: number, p: T.Object3D = S) =>
    put(
      new T.Mesh(
        new T.PlaneGeometry(w, h),
        new T.MeshBasicMaterial({ map: glowTex, color: c, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, fog: false }),
      ),
      x, y, z, p,
    );

  const X0 = -GAP * 1.6, X1 = GAP * (N - 1) + GAP, L = X1 - X0, MX = (X0 + X1) / 2;

  /* Shift chiroqlari va har zonaning neon ramkasi (pol ostida aksi bilan) */
  const lit = new T.Group();
  S.add(lit);
  for (let x = X0; x < X1; x += 6.8) {
    box(4.2, 0.1, 0.16, neon("#cfe4ff", 2.2), x, 9.6, 1.5, lit);
    box(4.2, 0.1, 0.16, neon("#cfe4ff", 1.6), x, 9.6, -3.5, lit);
  }
  groups.forEach((c, i) => {
    const x = i * GAP;
    for (const s of [-1, 1]) {
      box(0.14, 8.4, 0.14, neon(c.color, 2.8), x + s * 8.6, 4.6, -5.1, lit);
      halo(c.color, 0.45, 3.4, 12, x + s * 8.6, 4.6, -5, lit);
    }
    box(17.3, 0.14, 0.14, neon(c.color, 2.8), x, 8.8, -5.1, lit);
    halo(c.color, 0.4, 20, 3.2, x, 8.8, -5, lit);
  });
  const mirror = lit.clone();
  mirror.scale.y = -1;
  S.add(mirror);

  /* Pol, sariq-qora chiziq, devor va shift */
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const floorTex = canvasTex(512, 512, (g, w) => {
    g.fillStyle = "#08113a";
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "150,180,255" : "0,0,20"},${rnd() * 0.06})`;
      g.fillRect(rnd() * w, rnd() * w, 2 + rnd() * 26, 1.5);
    }
    g.strokeStyle = "rgba(140,175,255,.28)";
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, w);
  });
  floorTex.wrapS = floorTex.wrapT = T.RepeatWrapping;
  floorTex.repeat.set(L / 5, 8);
  const floor = put(
    new T.Mesh(new T.PlaneGeometry(L, 40), new T.MeshStandardMaterial({ map: floorTex, metalness: 0.3, roughness: 0.45, transparent: true, opacity: 0.8 })),
    MX, 0, 10,
  );
  floor.rotation.x = -Math.PI / 2;
  const hazard = canvasTex(256, 32, (g, w, h) => {
    g.fillStyle = "#ffcf1f";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#0a0f2c";
    for (let i = -1; i < 9; i++) {
      g.beginPath();
      g.moveTo(i * 32, h);
      g.lineTo(i * 32 + 16, h);
      g.lineTo(i * 32 + 32, 0);
      g.lineTo(i * 32 + 16, 0);
      g.fill();
    }
  });
  hazard.wrapS = T.RepeatWrapping;
  hazard.repeat.set(L / 4, 1);
  put(new T.Mesh(new T.PlaneGeometry(L, 0.35), new T.MeshStandardMaterial({ map: hazard, roughness: 0.6 })), MX, 0.01, 3.3).rotation.x = -Math.PI / 2;
  box(L, 14, 0.3, dark, MX, 7, -9.2);
  box(L, 0.3, 30, dark, MX, 11.5, 4);

  /* Stellajlar va “servisai” qutilari */
  {
    type Row = [number, number, number, number, number, number, number?];
    const M = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), P = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
    const unit = new T.BoxGeometry(1, 1, 1);
    const instanced = (mat: T.Material, rows: Row[], cols?: string[]) => {
      const m = new T.InstancedMesh(unit, mat, rows.length);
      rows.forEach((a, i) => {
        Q.setFromAxisAngle(UP, a[6] ?? 0);
        m.setMatrixAt(i, M.compose(P.set(a[0], a[1], a[2]), Q, V.set(a[3], a[4], a[5])));
        if (cols) m.setColorAt(i, new T.Color(cols[i]));
      });
      m.frustumCulled = false;
      trash.push(m);
      S.add(m);
    };
    const posts: Row[] = [], beams: Row[] = [], crates: Row[] = [], tints: string[] = [];
    for (let x = X0 - 1.7 - (X0 % 3.4); x <= X1; x += 3.4) {
      for (const z of [-6.1, -8.2]) {
        posts.push([x, 4.4, z, 0.16, 8.8, 0.16]);
        for (const y of [0.35, 3, 5.65]) beams.push([x + 1.7, y, z, 3.4, 0.2, 0.12]);
      }
      for (const y of [0.45, 3.1, 5.75]) {
        let q = x + 0.3;
        while (q < x + 2.6) {
          const w = 0.75 + rnd() * 0.75, h = 0.8 + rnd() * 1.1;
          if (rnd() > 0.12) {
            crates.push([q + w / 2, y + h / 2, -6.9 - rnd() * 0.3, w * 0.94, h, 1.2, (rnd() - 0.5) * 0.12]);
            tints.push(rnd() < 0.3 ? colorOf(Math.round(q / GAP)) : rnd() < 0.5 ? "#3f5bd6" : "#c7d3ff");
          }
          q += w;
        }
      }
    }
    instanced(new T.MeshStandardMaterial({ color: "#3557ff", metalness: 0.7, roughness: 0.35 }), beams);
    instanced(steel, posts);
    const crateTex = canvasTex(256, 256, (g, w) => {
      g.fillStyle = "#8d99c4";
      g.fillRect(0, 0, w, w);
      g.strokeStyle = "#dfe7ff";
      g.lineWidth = 12;
      g.strokeRect(8, 8, w - 16, w - 16);
      g.fillStyle = "#5c6896";
      g.fillRect(0, 110, w, 14);
      g.fillStyle = "#fff";
      g.fillRect(40, 150, 120, 62);
      g.fillStyle = "#0a1a66";
      g.font = "900 25px Arial";
      g.fillText("servisai", 50, 190);
    });
    instanced(new T.MeshStandardMaterial({ map: crateTex, metalness: 0.35, roughness: 0.45 }), crates, tints);
  }

  /* Servis plitkasi: oldi — logotip (asl rangida), yon tomonlari — xrom */
  const tokenGeo = new T.ExtrudeGeometry(roundedRect(0.46), { depth: 0.24, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.07, bevelSegments: 3, curveSegments: 18 });
  tokenGeo.translate(0, 0, -0.12);
  const discGeo = new T.CylinderGeometry(1.04, 1.04, 0.22, 64).rotateX(Math.PI / 2);
  const makeToken = (cv: HTMLCanvasElement) => {
    const tex = new T.CanvasTexture(cv);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.repeat.set(0.5, 0.5);
    tex.offset.set(0.5, 0.5);
    const g = new T.Group();
    g.add(new T.Mesh(tokenGeo, [new T.MeshBasicMaterial({ map: tex, toneMapped: false }), chrome]));
    return g;
  };

  /* Zonalar: konveyer, projektor nuri, yozuv va xrom tagliklar */
  const beltTex = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = "#0b1236";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#1c2a66";
    g.fillRect(0, 0, 10, h);
    g.fillStyle = "#070c26";
    g.fillRect(10, 0, 6, h);
  });
  beltTex.wrapS = beltTex.wrapT = T.RepeatWrapping;
  const coneAlpha = canvasTex(4, 128, (g, w, h) => {
    const l = g.createLinearGradient(0, 0, 0, h);
    l.addColorStop(0, "#fff");
    l.addColorStop(1, "#000");
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
  });
  const baseGeo = new T.CylinderGeometry(1.15, 1.3, 0.22, 48);
  const postGeo = new T.CylinderGeometry(0.34, 0.34, 1, 24);
  const topGeo = new T.CylinderGeometry(1.2, 1.2, 0.12, 48);

  const zones = groups.map((c, ci) => {
    const z = new T.Group();
    z.position.x = ci * GAP;
    S.add(z);
    const belt = beltTex.clone();
    belt.repeat.set(30, 1);
    const bw = 19;
    box(bw, 0.3, 2.3, new T.MeshStandardMaterial({ map: belt, metalness: 0.5, roughness: 0.5 }), 0, 1.1, 0, z);
    for (const s of [-1, 1]) {
      box(bw, 0.34, 0.16, chrome, 0, 1.16, s * 1.24, z);
      box(bw, 0.06, 0.05, neon(c.color, 3), 0, 0.93, s * 1.31, z);
    }
    for (let x = -7.5; x <= 8; x += 5) box(0.3, 1, 1.9, dark, x, 0.5, 0, z);
    halo(c.color, 0.5, 22, 3.4, 0, 0.5, 1.5, z);
    const cone = put(
      new T.Mesh(
        new T.CylinderGeometry(0.7, 2.5, 8, 40, 1, true),
        new T.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.16, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false, alphaMap: coneAlpha }),
      ),
      0, 5.4, 0, z,
    );
    const signTex = canvasTex(1024, 160, (g, w, h) => {
      g.font = `italic 900 92px ${opts.font}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.shadowColor = c.color;
      g.shadowBlur = 30;
      g.fillStyle = "#fff";
      for (let k = 0; k < 2; k++) g.fillText(c.label, w / 2, h / 2, w - 40);
    });
    const sign = put(new T.Mesh(new T.PlaneGeometry(8.4, 1.31), new T.MeshBasicMaterial({ map: signTex, transparent: true, fog: false })), 0, 7.75, -4.9, z);
    const ring = put(new T.Mesh(new T.TorusGeometry(1.42, 0.045, 10, 64), neon(c.color, 3)), 0, 2.57, 0, z);
    ring.rotation.x = Math.PI / 2;
    const slots = c.items.map((it) => {
      const g = new T.Group();
      z.add(g);
      put(new T.Mesh(baseGeo, chrome), 0, 1.36, 0, g);
      const post = put(new T.Mesh(postGeo, steel), 0, 0, 0, g);
      const top = put(new T.Mesh(topGeo, chrome), 0, 0, 0, g);
      const token = makeToken(it.logo);
      g.add(token);
      const glow = halo(c.color, 0, 5.4, 5.4, 0, 3, -1.1, g);
      return { g, post, top, token, glow };
    });
    return { z, belt, cone, sign, ring, slots };
  });

  /* Kirish zali: aylanib turgan logotiplar o‘rtasida ServisAI belgisi, orqada robot ekrani */
  const hub = new T.Group();
  hub.position.x = -GAP;
  S.add(hub);
  const emblemTex = canvasTex(512, 512, (g, w) => {
    g.fillStyle = "#071038";
    g.fillRect(0, 0, w, w);
    if (emblem) g.drawImage(emblem, 0, 0, w, w);
  });
  const makeEmblem = () => {
    const g = new T.Group();
    g.add(new T.Mesh(discGeo, chrome));
    const face = new T.Mesh(new T.CircleGeometry(1, 64), new T.MeshBasicMaterial({ map: emblemTex, toneMapped: false }));
    face.position.z = 0.115;
    g.add(face);
    return g;
  };
  const big = makeEmblem();
  hub.add(big);
  halo("#2f7bff", 0.55, 11, 11, 0, 3.6, -1.6, hub);
  put(new T.Mesh(new T.CylinderGeometry(2.3, 2.6, 0.4, 64), chrome), 0, 0.2, 0, hub);
  put(new T.Mesh(new T.TorusGeometry(2.7, 0.06, 10, 80), neon("#22d3ee", 3)), 0, 0.3, 0, hub).rotation.x = Math.PI / 2;
  // Har bo‘limdan navbat bilan olingan 14 tagacha servis
  const orbit: T.Group[] = [];
  for (let k = 0; k < 10 && orbit.length < 14; k++)
    zones.forEach((z) => {
      if (z.slots[k] && orbit.length < 14) {
        const o = z.slots[k].token.clone();
        hub.add(o);
        orbit.push(o);
      }
    });
  if (robot) {
    const tex = canvasTex(robot.naturalWidth, robot.naturalHeight, (g) => g.drawImage(robot, 0, 0));
    put(new T.Mesh(new T.PlaneGeometry(5.6, 4.28), new T.MeshBasicMaterial({ map: tex, fog: false, color: "#d8d8d8" })), 0, 7.2, -5.4, hub);
    box(5.9, 4.55, 0.16, chrome, 0, 7.2, -5.52, hub);
  }

  /* Rolik eshik */
  const door = put(new T.Group(), -GAP, 0, 15);
  const slatMat = new T.MeshStandardMaterial({ color: "#8fa2dd", metalness: 0.85, roughness: 0.32 });
  const slats = Array.from({ length: 22 }, (_, i) => box(15, 0.47, 0.22, slatMat, 0, 0.25 + i * 0.5, 0, door));
  const frame = new T.MeshStandardMaterial({ color: "#101c5c", metalness: 0.6, roughness: 0.4 });
  for (const s of [-1, 1]) {
    box(9, 16, 0.8, frame, s * 12, 8, 0.1, door);
    box(0.16, 11, 0.2, neon("#22d3ee", 3), s * 7.4, 5.5, 0.55, door);
    halo("#22d3ee", 0.5, 3, 15, s * 7.4, 5.5, 0.6, door);
  }
  box(34, 5, 0.8, frame, 0, 13.5, 0.1, door);
  box(15, 0.16, 0.2, neon("#22d3ee", 3), 0, 11.1, 0.55, door);
  const doorLogo = makeEmblem();
  doorLogo.scale.setScalar(1.7);
  door.add(doorLogo);
  const doorGlow = halo("#2f7bff", 0.6, 11, 11, 0, 5.4, 0.3, door);

  /* Quti tashuvchi robotlar */
  const carts = [0, 1, 2, 3].map((i) => {
    const g = new T.Group();
    box(1.5, 0.36, 1.1, chrome, 0, 0.36, 0, g);
    box(1.52, 0.07, 1.12, neon(groups[(i + 1) % N].color, 3), 0, 0.5, 0, g);
    box(1.05, 0.9, 0.9, slatMat, 0, 1, 0, g);
    S.add(g);
    return g;
  });

  /* Chang zarralari */
  const pg = new T.BufferGeometry();
  const pa: number[] = [];
  for (let i = 0; i < 700; i++) pa.push(X0 + ((i * 7.31) % L), ((i * 3.77) % 9) + 0.4, ((i * 5.13) % 13) - 5);
  pg.setAttribute("position", new T.Float32BufferAttribute(pa, 3));
  const dust = new T.Points(pg, new T.PointsMaterial({ map: glowTex, color: "#9fc2ff", size: 0.09, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }));
  S.add(dust);

  /* ---------- Harakat ---------- */
  const intro = opts.still || introShown ? 0 : INTRO;
  introShown = true;
  const live = { cat: intro ? -1 : 0, sel: groups.map(() => 0), pop: 0, spin: 0 };
  let target: WorldState = { cat: 0, sel: groups.map(() => 0), pop: 0 };
  let first = true, lastPop = 0, mx = 0, smx = 0, W = 1, H = 1;

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && !opts.still) mx = e.clientX / innerWidth - 0.5;
  };
  addEventListener("pointermove", onMove);
  const fit = () => {
    W = Math.max(1, host.clientWidth);
    H = Math.max(1, host.clientHeight);
    R.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
    R.setSize(W, H, false);
    cam.aspect = W / H;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(host);
  fit();
  let visible = true;
  const io = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
  io.observe(host);

  let raf = 0, last = performance.now(), t = 0, age = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible) return;
    const q = opts.still ? 1 : 1 - Math.exp(-dt * 6);
    if (!opts.still) t += dt;
    age += dt;

    // Kirish: eshik ko‘tariladi, kamera zaldan o‘tib birinchi zonaga boradi
    const entering = age < intro;
    const f = entering ? cubic(cl((age - 0.9) / 2.3)) : 1;
    const lift = entering ? cubic(cl((age - 0.35) / 1.2)) : 1;
    if (entering) live.cat = -1 + f;
    else live.cat += (target.cat - live.cat) * q * 0.8;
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
    const wide = W / H > 1.05;

    zones.forEach((z, ci) => {
      z.z.visible = Math.abs(ci - live.cat) < 1.3;
      if (!z.z.visible) return;
      const sel = live.sel[ci];
      const me = ci === Math.round(live.cat);
      const pop = me ? live.pop : 0;
      z.belt.offset.x = ((sel * SP) / 19) * 30;
      z.slots.forEach((o, i) => {
        const d = i - sel, a = Math.abs(d), e = ease(cl(1 - a));
        o.g.visible = a < 2.7;
        if (!o.g.visible) return;
        o.g.position.x = d * SP;
        const li = 0.05 + e * 0.95;
        o.top.position.y = 1.5 + li;
        o.post.position.y = 1.45 + li / 2;
        o.post.scale.y = li;
        const sc = 0.72 + 0.6 * e + pop * 0.28 * e;
        o.token.scale.setScalar(sc);
        o.token.position.y = 1.6 + li + 1.13 * sc + Math.sin(t * 1.7 + i) * 0.06 * e;
        o.token.rotation.y = d * -0.5 + Math.sin(t * 1.3) * 0.34 * e + (me ? live.spin * e : 0);
        o.token.rotation.z = Math.sin(t * 1.1) * 0.04 * e;
        (o.glow.material as T.MeshBasicMaterial).opacity = 0.5 * e;
        o.glow.position.y = o.token.position.y;
        o.glow.scale.setScalar(1 + pop * 0.9);
      });
      z.ring.scale.setScalar(1 + pop * 1.6);
      (z.cone.material as T.MeshBasicMaterial).opacity = 0.15 + 0.03 * Math.sin(t * 3) + pop * 0.25;
      z.sign.visible = wide;
    });

    hub.visible = door.visible = entering;
    if (entering) {
      big.position.y = 3.6 + Math.sin(t * 1.4) * 0.08;
      big.scale.setScalar(1.55);
      big.rotation.y = Math.sin(t * 0.9) * 0.28;
      orbit.forEach((o, i) => {
        const a = (i / orbit.length) * Math.PI * 2 + t * 0.45;
        o.position.set(Math.cos(a) * 4.3, 3.5 - Math.sin(a) * 2, Math.sin(a) * 4.3);
        o.rotation.y = Math.sin(t + i) * 0.5;
        o.scale.setScalar(0.52);
      });
      slats.forEach((m, i) => {
        const y = 0.25 + i * 0.5 + lift * 11.4;
        m.position.y = Math.min(y, 11.2 + (i % 3) * 0.02);
        m.visible = y < 11.6;
      });
      doorLogo.position.set(0, 5.4 + lift * 11.4, 0.55);
      doorGlow.position.y = 5.4 + lift * 11.4;
      doorLogo.visible = doorGlow.visible = lift < 0.55;
    }

    carts.forEach((g, i) => {
      const x = ((t * (1.5 + i * 0.35) + i * 9) % 26) - 13;
      g.position.set(live.cat * GAP + (i % 2 ? -x : x), 0, i % 2 ? -3.2 : -4.3);
    });
    dust.position.y = Math.sin(t * 0.3) * 0.3;

    const cx = live.cat * GAP, sx = wide ? -2.4 : 0;
    rim.color.set(live.cat < -0.5 ? "#3a8bff" : colorOf(Math.round(live.cat)));
    rim.position.set(cx, 2.2, 3.4);
    key.position.set(cx + 1.5, 9, 7.5);
    key.target.position.set(cx, 3.2, 0);
    // Yakuniy nuqta kirish yo‘lining oxiri bilan bir xil — kamera “sakramaydi”
    const end = { x: sx + smx * 1.2, y: 3.9, z: wide ? 10.6 : 12.2, lx: sx, ly: wide ? 3.4 : 2.7, fov: wide ? 46 : 47 };
    if (entering) {
      const arc = Math.sin(f * Math.PI), px = -GAP + f * GAP;
      cam.position.set(px + end.x * f, 4 + arc * 0.8 + (end.y - 4) * f, 25 + (end.z - 25) * f);
      cam.lookAt(px + arc * 5 + end.lx * f, 3.6 + (end.ly - 3.6) * f, 0);
      cam.fov = 47 + arc * 16 + (end.fov - 47) * f;
    } else {
      cam.position.set(cx + end.x, end.y, end.z);
      cam.lookAt(cx + end.lx, end.ly, 0);
      cam.fov = end.fov;
    }
    cam.updateProjectionMatrix();
    R.render(S, cam);
  };
  raf = requestAnimationFrame(loop);

  return {
    intro, // kirish animatsiyasi davomiyligi, soniya
    update(s: WorldState) {
      target = s;
      if (first) {
        first = false;
        lastPop = s.pop;
      }
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      removeEventListener("pointermove", onMove);
      S.traverse((o) => {
        if (o instanceof T.Mesh || o instanceof T.Points) {
          o.geometry.dispose();
          for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as (T.Material & { map?: T.Texture | null })[]) {
            m.map?.dispose();
            m.dispose();
          }
        }
      });
      trash.push(glowTex, coneAlpha, beltTex);
      trash.forEach((x) => x.dispose());
      R.dispose();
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

function white(g: CanvasRenderingContext2D) {
  const S = g.canvas.width;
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
  // Ish o‘lchami rasmning o‘ziga qarab: yuklangan katta rasm tiniq qoladi, kichigi behuda cho‘zilmaydi
  const M = cl(Math.max(im.naturalWidth, im.naturalHeight) || 512, 256, 1024);
  const S = (g.canvas.width = g.canvas.height = M > 512 ? 1024 : 512);
  g.imageSmoothingQuality = "high";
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
    // Fonsiz belgi: oq yoki juda och bo‘lsa — to‘q plitkada, aks holda oqda
    let n = 0, pale = 0;
    for (let o = 0; o < a.length; o += 16)
      if (a[o + 3] > 128) {
        n++;
        if (Math.min(a[o], a[o + 1], a[o + 2]) > 205) pale++;
      }
    if (pale / Math.max(n, 1) > 0.8) {
      g.fillStyle = NIGHT;
      g.fillRect(0, 0, S, S);
    } else white(g);
    place(0.7);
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
  c.width = c.height = 512;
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
    const S = c.width;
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
  const S = c.width;
  const tg = g.createLinearGradient(S * 0.25, S * 0.2, S * 0.75, S * 0.8);
  tg.addColorStop(0, tint ?? "#4f7cff");
  tg.addColorStop(1, "#7c3aed");
  g.fillStyle = tg;
  g.font = `800 ${S * 0.55}px Poppins, Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText((fallback.name.trim()[0] ?? "?").toUpperCase(), S / 2, S / 2 + 14);
  return c;
}
