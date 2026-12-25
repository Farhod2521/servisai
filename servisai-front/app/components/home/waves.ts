// Bosh sahifa vitrinasi orqasidagi harakatlanuvchi fon: ipak to‘lqin lentalari va yorqin gumbaz.
// Oddiy 2D canvas — har kadrda bir necha yuz chiziq, kuchsiz qurilmalarda ham yengil.

type Ribbon = {
  /** Lentaning markaziy chizig‘i: x (0..1) → y (0..1) */
  y: (x: number, t: number) => number;
  colors: string[];
  lines: number;
  spread: number;
  alpha: number;
};

const RIBBONS: Ribbon[] = [
  // Pastdan chapdan o‘ngga ko‘tariluvchi ko‘k lenta
  {
    y: (x, t) => 0.86 - 0.22 * x + 0.06 * Math.sin(x * 5 + t * 0.6),
    colors: ["rgba(59,130,246,0)", "rgba(59,130,246,.9)", "rgba(99,102,241,.8)", "rgba(34,211,238,0)"],
    lines: 26,
    spread: 0.0042,
    alpha: 0.32,
  },
  // O‘ng pastdagi feruza-binafsha lenta
  {
    y: (x, t) => 0.98 - 0.42 * Math.max(0, x - 0.45) + 0.05 * Math.sin(x * 7 - t * 0.5),
    colors: ["rgba(124,58,237,0)", "rgba(139,92,246,.8)", "rgba(34,211,238,.95)", "rgba(34,211,238,.4)"],
    lines: 30,
    spread: 0.0038,
    alpha: 0.36,
  },
  // Yuqoridan o‘tuvchi xira binafsha lenta
  {
    y: (x, t) => 0.18 + 0.1 * Math.sin(x * 3.2 + t * 0.35) + 0.05 * x,
    colors: ["rgba(168,85,247,0)", "rgba(168,85,247,.55)", "rgba(59,130,246,.45)", "rgba(59,130,246,0)"],
    lines: 18,
    spread: 0.005,
    alpha: 0.16,
  },
];

export function startWaves(canvas: HTMLCanvasElement, opts: { still: boolean; domeX: () => number }) {
  const g = canvas.getContext("2d")!;
  let W = 1, H = 1, raf = 0, t = 0, last = performance.now();

  const fit = () => {
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);
  fit();

  let visible = true;
  const io = new IntersectionObserver((e) => (visible = e[0].isIntersecting));
  io.observe(canvas);

  const draw = () => {
    g.clearRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";

    // Gumbaz: vitrina ortidagi katta yorqin doira
    const cx = opts.domeX() * W, cy = H * 0.66, r = Math.min(W * 0.36, H * 0.62);
    const glow = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.15);
    glow.addColorStop(0, "rgba(76,70,229,.30)");
    glow.addColorStop(0.6, "rgba(37,56,180,.16)");
    glow.addColorStop(1, "rgba(5,10,36,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    g.save();
    g.globalCompositeOperation = "lighter";
    const edge = g.createLinearGradient(cx - r, cy - r, cx + r, cy);
    edge.addColorStop(0, "rgba(56,189,248,.9)");
    edge.addColorStop(0.5, "rgba(99,102,241,.85)");
    edge.addColorStop(1, "rgba(168,85,247,.2)");
    g.strokeStyle = edge;
    g.lineWidth = 2;
    g.shadowColor = "rgba(99,102,241,.9)";
    g.shadowBlur = 40;
    g.beginPath();
    g.arc(cx, cy, r, Math.PI * 1.02, Math.PI * 1.98);
    g.stroke();
    g.shadowBlur = 0;

    // Ipak lentalar: ko‘plab yupqa parallel to‘lqinlar
    const step = Math.max(8, W / 90);
    for (const rb of RIBBONS) {
      const lg = g.createLinearGradient(0, 0, W, 0);
      rb.colors.forEach((c, i) => lg.addColorStop(i / (rb.colors.length - 1), c));
      g.strokeStyle = lg;
      g.lineWidth = 1;
      g.globalAlpha = rb.alpha;
      for (let k = 0; k < rb.lines; k++) {
        const off = (k - rb.lines / 2) * rb.spread;
        g.beginPath();
        for (let x = -step; x <= W + step; x += step) {
          const u = x / W;
          const y = (rb.y(u, t + k * 0.035) + off * (1 + 0.6 * Math.sin(u * 4 + t * 0.4 + k * 0.1))) * H;
          if (x < 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.restore();
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!visible) return;
    if (!opts.still) t += dt;
    draw();
  };
  if (opts.still) draw();
  else raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    io.disconnect();
  };
}
