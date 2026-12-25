import { heroMetrics, isLight, onTheme } from "./metrics";

// Vitrina orqasidagi fon: yorqin gumbaz va nuqtali to‘r-lentalar (chetlari neon chiziq).
// Oddiy 2D canvas, soniyasiga 30 kadr — kuchsiz qurilmalarda ham yengil.

type P = [number, number];
type Ribbon = {
  /** Lentaning ikki cheti: bir xil sondagi tayanch nuqtalar */
  a: P[];
  b: P[];
  /** Nuqtalar nimaga nisbatan: podium markazi yoki ekranning o‘ng/chap pastki burchagi */
  from: "center" | "right" | "left";
  colors: [number, string][];
  lines: number;
  dots: number;
  edgeB: number;
  sway: number;
};

const RIBBONS: Ribbon[] = [
  // Gumbazning chap tomonidagi “barg”
  {
    from: "center",
    a: [[-2.5, -5.1], [-3.7, -4.6], [-4.2, -3.75], [-3.65, -3.05], [-2.6, -2.72], [-1.5, -2.15]],
    b: [[-2.5, -5.1], [-2.35, -4.8], [-2.1, -4.3], [-1.8, -3.7], [-1.5, -3.0], [-1.2, -2.15]],
    colors: [[0.06, "59,130,246,0"], [0.3, "37,99,235,.6"], [0.5, "56,150,255,1"], [0.8, "139,92,246,1"], [1, "168,85,247,.5"]],
    lines: 26,
    dots: 0.5,
    edgeB: 0,
    sway: 0.09,
  },
  // Pastda chapdan podium ostiga tushuvchi ko‘k-binafsha lenta
  {
    from: "center",
    a: [[-8.2, 1.9], [-6.9, 1.2], [-5.7, 1.12], [-4.6, 1.65], [-3.6, 2.5], [-2.2, 2.95]],
    b: [[-7.4, 3.0], [-6.2, 2.65], [-5.2, 2.3], [-4.4, 2.35], [-3.4, 2.75], [-2.2, 2.98]],
    colors: [[0.13, "59,130,246,0"], [0.4, "79,110,255,.75"], [0.62, "124,92,246,1"], [0.85, "59,130,246,.8"], [1, "59,130,246,0"]],
    lines: 24,
    dots: 0.6,
    edgeB: 0.45,
    sway: 0.14,
  },
  // O‘ng pastdagi feruza lenta
  {
    from: "right",
    a: [[-5.4, -0.85], [-4.1, -1.25], [-2.9, -1.42], [-1.9, -1.75], [-0.9, -2.7], [0.4, -3.15]],
    b: [[-5.4, -0.8], [-4.1, -1.2], [-2.9, -1.36], [-1.9, -1.1], [-0.9, -0.45], [0.4, 0.15]],
    colors: [[0, "34,211,238,0"], [0.3, "45,170,230,.6"], [0.55, "34,225,238,1"], [1, "20,184,200,.75"]],
    lines: 30,
    dots: 0.62,
    edgeB: 0.9,
    sway: 0.12,
  },
  // Chap chetdagi xira feruza chiziq
  {
    from: "left",
    a: [[-0.4, -4.6], [0.2, -3.9], [0.7, -3.3], [1.3, -2.9]],
    b: [[-0.4, -2.6], [0, -2.7], [0.5, -2.8], [1.3, -2.9]],
    colors: [[0, "34,211,238,.45"], [0.6, "34,180,238,.3"], [1, "34,211,238,0"]],
    lines: 14,
    dots: 0.35,
    edgeB: 0,
    sway: 0.08,
  },
];

/** Nuqtalar orqali silliq egri chiziq (Catmull–Rom → Bezier) */
function curve(g: CanvasRenderingContext2D, p: P[], move = true) {
  if (move) g.moveTo(p[0][0], p[0][1]);
  else g.lineTo(p[0][0], p[0][1]);
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[Math.max(0, i - 1)], p1 = p[i], p2 = p[i + 1], p3 = p[Math.min(p.length - 1, i + 2)];
    g.bezierCurveTo(
      p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6,
      p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6,
      p2[0], p2[1],
    );
  }
}

/** Neon chiziq: bir necha qalin-shaffof qatlam + ingichka yorqin o‘zak */
const GLOW: [number, number][] = [[26, 0.035], [15, 0.06], [8, 0.13], [4, 0.28], [1.6, 1]];

export function startWaves(canvas: HTMLCanvasElement, opts: { still: boolean }) {
  const g = canvas.getContext("2d")!;
  let W = 1, H = 1, raf = 0, t = 0, last = 0;

  const draw = () => {
    const { cx, sy, u, wide } = heroMetrics(W, H);
    g.clearRect(0, 0, W, H);
    // Yorug‘ fonda ranglar qo‘shilib oqarib ketmasligi uchun oddiy ustma-ust chiziladi
    const light = isLight();
    g.globalCompositeOperation = light ? "source-over" : "lighter";
    g.lineCap = "round";

    const spot = (x: number, y: number, r: number, c: string, o: number) => {
      if (light) o *= 0.6;
      const s = g.createRadialGradient(x, y, 0, x, y, r);
      s.addColorStop(0, `rgba(${c},${o})`);
      s.addColorStop(0.45, `rgba(${c},${o * 0.38})`);
      s.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = s;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    // Yorug‘lik faqat vitrina atrofida, qolgan fon qorong‘i
    spot(cx - 0.6 * u, sy - 1.6 * u, 4.6 * u, "70,50,225", 0.28);
    spot(cx + 1.4 * u, sy - 0.6 * u, 4.2 * u, "20,90,235", 0.22);
    spot(cx, sy + 0.7 * u, 4.4 * u, "50,60,210", 0.3);
    spot(0, H, 4.5 * u, "70,40,190", 0.28);

    // Gumbaz
    const r = 3.42 * u, cy = sy - 1.15 * u;
    const body = g.createRadialGradient(cx, cy, r * 0.62, cx, cy, r);
    body.addColorStop(0, "rgba(30,64,220,0)");
    body.addColorStop(1, "rgba(50,90,255,.15)");
    g.fillStyle = body;
    g.beginPath();
    g.arc(cx, cy, r, Math.PI, 0);
    g.fill();
    const edge = g.createLinearGradient(cx - r, cy + r * 0.2, cx + r * 0.95, cy - r * 0.35);
    edge.addColorStop(0, "rgba(168,85,247,0)");
    edge.addColorStop(0.16, "rgba(150,80,250,.75)");
    edge.addColorStop(0.36, "rgba(90,120,255,1)");
    edge.addColorStop(0.6, "rgba(70,180,255,1)");
    edge.addColorStop(0.82, "rgba(60,120,255,.4)");
    edge.addColorStop(1, "rgba(60,100,255,0)");
    g.strokeStyle = edge;
    const breath = 0.9 + 0.1 * Math.sin(t * 0.9);
    for (const [w, o] of [[54, 0.03], [34, 0.045], ...GLOW] as [number, number][]) {
      g.lineWidth = w * Math.max(0.6, u / 95);
      g.globalAlpha = o * breath;
      g.beginPath();
      g.arc(cx, cy, r, Math.PI * 0.94, Math.PI * 2.02);
      g.stroke();
    }

    RIBBONS.forEach((rb, ri) => {
      if (!wide && rb.from === "left") return;
      const ox = rb.from === "center" ? cx : rb.from === "right" ? W : 0;
      const oy = rb.from === "center" ? sy : rb.from === "right" ? H : H * 0.95;
      const at = (p: P[], ph: number): P[] =>
        p.map(([x, y], i) => [
          ox + (x + rb.sway * 0.6 * Math.sin(t * 0.45 + i * 1.1 + ph + ri)) * u,
          oy + (y + rb.sway * Math.sin(t * 0.6 + i * 0.9 + ph + ri * 2)) * u,
        ]);
      const A = at(rb.a, 0), B = at(rb.b, 0.5);
      const xs = [...A, ...B].map((p) => p[0]);
      const lg = g.createLinearGradient(Math.min(...xs), 0, Math.max(...xs), 0);
      // “Barg” orqaga qaytadi, shuning uchun uning rangi balandlik bo‘yicha
      const col = ri === 0 ? g.createLinearGradient(0, A[0][1], 0, A[A.length - 1][1]) : lg;
      rb.colors.forEach(([s, c]) => col.addColorStop(s, `rgba(${light ? c.replace(/^(34,2\d\d,238|20,184,200)/, "8,145,190") : c})`));

      // Yengil to‘ldirish
      g.globalAlpha = 0.13;
      // “Barg”ning o‘ng tomoni gumbaz ichida asta yo‘qoladi
      const soft = g.createLinearGradient(Math.min(...xs), 0, Math.max(...xs), 0);
      soft.addColorStop(0, "rgba(56,130,255,1)");
      soft.addColorStop(0.45, "rgba(90,90,250,.6)");
      soft.addColorStop(0.75, "rgba(110,80,250,0)");
      g.fillStyle = ri === 0 ? soft : col;
      g.beginPath();
      curve(g, A);
      curve(g, [...B].reverse(), false);
      g.closePath();
      g.fill();

      // Nuqtali to‘r: ikki chet orasidagi oraliq chiziqlar
      g.strokeStyle = col;
      g.lineWidth = 1.15;
      for (let k = 1; k < rb.lines; k++) {
        const f = (k / rb.lines) ** 1.25;
        g.globalAlpha = rb.dots * (1 - f * (rb.edgeB ? 0.35 : 0.85));
        g.setLineDash([0.6, 4.6]);
        g.lineDashOffset = (k % 2) * 2.6 - t * 3;
        g.beginPath();
        curve(g, A.map((p, i) => [p[0] + (B[i][0] - p[0]) * f, p[1] + (B[i][1] - p[1]) * f]));
        g.stroke();
      }
      g.setLineDash([]);

      // Neon chetlar
      for (const [line, k] of [[A, 1], [B, rb.edgeB]] as [P[], number][]) {
        if (!k) continue;
        for (const [w, o] of GLOW) {
          g.lineWidth = w;
          g.globalAlpha = o * k * 0.9;
          g.beginPath();
          curve(g, line);
          g.stroke();
        }
      }
    });
    g.globalAlpha = 1;
  };

  const fit = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  };
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);

  let visible = true;
  const offTheme = onTheme(draw);
  const io = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
  io.observe(canvas);

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (!visible || now - last < 32) return;
    t += Math.min(0.06, (now - last) / 1000);
    last = now;
    draw();
  };
  if (!opts.still) raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
    offTheme();
  };
}
