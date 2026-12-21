"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { DayPoint } from "../lib/api";
import { formatPrice } from "../mahsulotlar/catalog-data";

/* ---------- Yordamchilar ---------- */

const MONTHS = ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"];
const WEEKDAYS = ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"];

/** "2026-12-17" -> Date (lokal yarim tun) */
const parseDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const shortDay = (iso: string) => {
  const d = parseDay(iso);
  return `${d.getDate()}-${MONTHS[d.getMonth()]}`;
};
export const longDay = (iso: string) => {
  const d = parseDay(iso);
  return `${d.getDate()}-${MONTHS[d.getMonth()]}, ${WEEKDAYS[d.getDay()]}`;
};

export function shortNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")} mln`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}

/** Grafik o‘qi uchun "chiroyli" maksimum: 150, 2 mln, 40 ... */
function niceMax(v: number) {
  if (v <= 0) return 4;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10;
  return nice * exp;
}

/** Nuqtalar orqali silliq egri chiziq (Catmull-Rom → Bezier), pastki chegaradan chiqmaydi */
function smoothPath(points: { x: number; y: number }[], minY: number, maxY: number) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0].x},${points[0].y}`;
  const clamp = (y: number) => Math.min(maxY, Math.max(minY, y));
  let d = `M${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = clamp(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clamp(p2.y - (p3.y - p1.y) / 6);
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/* ---------- Kichik grafik (statistika kartalari uchun) ---------- */

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const id = useId();
  const W = 110;
  const H = 42;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => ({
    x: values.length > 1 ? (i / (values.length - 1)) * W : W / 2,
    y: H - 4 - (v / max) * (H - 10),
  }));
  const line = smoothPath(pts, 2, H - 2);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-10 w-full" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.3} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {pts.length > 1 && <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#${id})`} />}
      <path d={line} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* ---------- Asosiy grafik ---------- */

export type Metric = "revenue" | "orders" | "users";

export const METRICS: Record<Metric, { label: string; color: string; format: (n: number) => string }> = {
  revenue: { label: "Daromad", color: "#1557ff", format: (n) => `${formatPrice(n)} so‘m` },
  orders: { label: "Buyurtmalar", color: "#8b5cf6", format: (n) => `${n} ta` },
  users: { label: "Foydalanuvchilar", color: "#10b981", format: (n) => `+${n}` },
};

export function SalesChart({ data, metric }: { data: DayPoint[]; metric: Metric }) {
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const W = 600;
  const H = 290;
  const P = { top: 14, right: 16, bottom: 30, left: 46 };
  const innerW = W - P.left - P.right;
  const innerH = H - P.top - P.bottom;
  const color = METRICS[metric].color;
  // Ikkinchi (xira) chiziq: daromadda — buyurtmalar, qolganida — daromad
  const second: Metric = metric === "revenue" ? "orders" : "revenue";

  const { max, pts, pts2, line, line2 } = useMemo(() => {
    const max = niceMax(Math.max(...data.map((d) => d[metric])));
    const max2 = Math.max(1, ...data.map((d) => d[second]));
    const x = (i: number) => P.left + (data.length > 1 ? (i / (data.length - 1)) * innerW : innerW / 2);
    const pts = data.map((d, i) => ({ x: x(i), y: P.top + innerH - (d[metric] / max) * innerH }));
    const pts2 = data.map((d, i) => ({ x: x(i), y: P.top + innerH - (d[second] / max2) * innerH * 0.35 }));
    return {
      max,
      pts,
      pts2,
      line: smoothPath(pts, P.top, P.top + innerH),
      line2: smoothPath(pts2, P.top, P.top + innerH),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, metric]);

  const onMove = (e: React.MouseEvent) => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box || data.length === 0) return;
    const sx = ((e.clientX - box.left) / box.width) * W;
    const i = Math.round(((sx - P.left) / innerW) * (data.length - 1));
    setHover(Math.min(data.length - 1, Math.max(0, i)));
  };

  const labelEvery = Math.max(1, Math.ceil(data.length / 10));
  const h = hover !== null ? data[hover] : null;

  return (
    <div ref={wrap} className="relative select-none" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${METRICS[metric].label} grafigi`}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.28} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>

        {[0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
          const y = P.top + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={P.left} x2={W - P.right} y1={y} y2={y} className="stroke-slate-100" />
              <text x={P.left - 8} y={y + 4} textAnchor="end" className="fill-slate-400 text-[12px]">
                {shortNum(max * t)}
              </text>
            </g>
          );
        })}

        {data.map((d, i) =>
          i % labelEvery === 0 || (i === data.length - 1 && i % labelEvery >= labelEvery * 0.6) ? (
            <text key={d.date} x={pts[i].x} y={H - 8} textAnchor="middle" className="fill-slate-400 text-[12px]">
              {shortDay(d.date)}
            </text>
          ) : null,
        )}

        {pts.length > 1 && (
          <path d={`${line} L${pts[pts.length - 1].x},${P.top + innerH} L${pts[0].x},${P.top + innerH} Z`} fill={`url(#${id})`} />
        )}
        <path d={line2} fill="none" stroke={METRICS[second].color} strokeOpacity={0.45} strokeWidth={2} />
        <path d={line} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" />

        {hover !== null && (
          <g>
            <line x1={pts[hover].x} x2={pts[hover].x} y1={P.top} y2={P.top + innerH} stroke={color} strokeDasharray="4 4" strokeOpacity={0.6} />
            <circle cx={pts2[hover].x} cy={pts2[hover].y} r={4} fill={METRICS[second].color} stroke="#fff" strokeWidth={2} />
            <circle cx={pts[hover].x} cy={pts[hover].y} r={6} fill={color} stroke="#fff" strokeWidth={3} />
          </g>
        )}
      </svg>

      {h && hover !== null && (
        <div
          className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-xl bg-white px-3.5 py-2.5 text-xs shadow-xl ring-1 ring-slate-100"
          style={{
            left: `${(pts[hover].x / W) * 100}%`,
            transform: `translateX(${hover > data.length / 2 ? "calc(-100% - 14px)" : "14px"})`,
          }}
        >
          <p className="mb-1.5 text-slate-500">{longDay(h.date)}</p>
          {(["revenue", "orders", "users"] as Metric[]).map((m) => (
            <p key={m} className="flex items-center gap-2 py-0.5">
              <span className="size-2 rounded-full" style={{ background: METRICS[m].color }} />
              <span className="text-slate-600">{METRICS[m].label}:</span>
              <b className="ml-auto pl-2">{METRICS[m].format(h[m])}</b>
            </p>
          ))}
        </div>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-5 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: color }} /> {METRICS[metric].label}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full border-2" style={{ borderColor: METRICS[second].color }} /> {METRICS[second].label}
        </span>
      </div>
    </div>
  );
}

/* ---------- Halqa (donut) diagramma ---------- */

export function Donut({ parts, total, label }: { parts: { value: number; color: string }[]; total: number; label: string }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  const gap = parts.filter((p) => p.value > 0).length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="relative size-40 shrink-0">
      <svg viewBox="0 0 140 140" className="size-full -rotate-90">
        <circle cx={70} cy={70} r={R} fill="none" className="stroke-slate-100" strokeWidth={18} />
        {total > 0 &&
          parts.map((p, i) => {
            if (p.value <= 0) return null;
            const len = (p.value / total) * C;
            const el = (
              <circle
                key={i}
                cx={70}
                cy={70}
                r={R}
                fill="none"
                stroke={p.color}
                strokeWidth={18}
                strokeDasharray={`${Math.max(len - gap, 0.5)} ${C}`}
                strokeDashoffset={-offset}
                className="transition-all duration-700"
              />
            );
            offset += len;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className="text-3xl font-extrabold leading-none">{total}</p>
          <p className="mt-1 text-xs text-slate-500">{label}</p>
        </div>
      </div>
    </div>
  );
}
