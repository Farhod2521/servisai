"use client";

import { useMemo, useState } from "react";
import type { DayPoint } from "../lib/api";
import { formatPrice } from "../mahsulotlar/catalog-data";

/** Kunlik sotuv grafigi (SVG, kutubxonasiz): ustunlar — tushum, chiziq — buyurtmalar soni. */
export default function RevenueChart({ data }: { data: DayPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 220;
  const PAD = { top: 16, right: 40, bottom: 26, left: 40 };

  const { maxRevenue, maxOrders, bars, line } = useMemo(() => {
    const maxRevenue = Math.max(1, ...data.map((d) => d.revenue));
    const maxOrders = Math.max(1, ...data.map((d) => d.orders));
    const innerW = W - PAD.left - PAD.right;
    const innerH = H - PAD.top - PAD.bottom;
    const step = data.length ? innerW / data.length : innerW;
    const bars = data.map((d, i) => ({
      x: PAD.left + i * step + step * 0.18,
      w: step * 0.64,
      h: (d.revenue / maxRevenue) * innerH,
      y: PAD.top + innerH - (d.revenue / maxRevenue) * innerH,
    }));
    const line = data.map((d, i) => ({
      x: PAD.left + i * step + step / 2,
      y: PAD.top + innerH - (d.orders / maxOrders) * innerH * 0.9,
    }));
    return { maxRevenue, maxOrders, bars, line };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const active = hover !== null ? data[hover] : null;
  const linePath = line.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  return (
    <div className="relative">
      {/* Hover xolati */}
      <div className="pointer-events-none absolute right-2 top-0 text-right text-xs text-slate-500" aria-hidden>
        <p>
          Eng katta kunlik tushum: <b className="text-slate-700">{formatPrice(maxRevenue)} so‘m</b>
        </p>
        <p>
          Kunlik buyurtmalar: <b className="text-slate-700">max {maxOrders}</b>
        </p>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="mt-6 w-full" role="img" aria-label="Kunlik sotuvlar grafigi">
        {/* Gorizontal setka */}
        {[0.25, 0.5, 0.75, 1].map((t) => {
          const y = PAD.top + (H - PAD.top - PAD.bottom) * (1 - t);
          return (
            <g key={t}>
              <line x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} className="stroke-slate-200" strokeDasharray="3 5" />
              <text x={PAD.left - 6} y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px]">
                {shortNum(maxRevenue * t)}
              </text>
            </g>
          );
        })}

        {/* Ustunlar */}
        {bars.map((b, i) => (
          <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <rect x={b.x - 2} y={PAD.top} width={b.w + 4} height={H - PAD.top - PAD.bottom} className="fill-transparent" />
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={Math.max(b.h, 2)}
              rx={4}
              className={`transition-colors ${hover === i ? "fill-brand" : "fill-brand/70"}`}
            />
          </g>
        ))}

        {/* Buyurtmalar chizig‘i */}
        <path d={linePath} fill="none" className="stroke-amber-500" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {line.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={hover === i ? 4 : 2.5} className="fill-amber-500" />
        ))}

        {/* Sana yozuvlari */}
        {data.map((d, i) =>
          i % Math.ceil(data.length / 8) === 0 ? (
            <text key={d.date} x={bars[i].x + bars[i].w / 2} y={H - 8} textAnchor="middle" className="fill-slate-400 text-[10px]">
              {d.date.slice(8)}.{d.date.slice(5, 7)}
            </text>
          ) : null,
        )}
      </svg>

      {/* Hover kartochkasi */}
      {active && hover !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-lg"
          style={{ left: `${(bars[hover].x + bars[hover].w / 2) * (100 / W)}%`, top: 0 }}
        >
          <p className="font-semibold">{new Date(active.date).toLocaleDateString("uz-UZ", { day: "numeric", month: "long" })}</p>
          <p className="text-blue-300">💰 {formatPrice(active.revenue)} so‘m</p>
          <p className="text-amber-300">🧾 {active.orders} ta buyurtma</p>
        </div>
      )}

      <div className="mt-2 flex items-center gap-4 text-xs text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-brand" /> Tushum
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-amber-500" /> Buyurtmalar
        </span>
      </div>
    </div>
  );
}

function shortNum(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".0", "")} mln`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return String(Math.round(n));
}
