"use client";

import { useEffect, useRef } from "react";

/** Panel o‘lchamlari: top/bottom — chetlari, r — burchak, h/d — chuqurcha yarim eni va chuqurligi, pad — ikki yon bo‘shliq */
export type DockShape = { top: number; bottom: number; r: number; h: number; d: number; pad: number };

/** Shar ostida chuqurchasi bor panel shakli; x — shar markazi (null — chuqurchasiz), w — panel eni */
function dockPath({ top: T, bottom: B, r, h, d }: DockShape, x: number | null, w: number) {
  const dip =
    x === null
      ? ""
      : `L${Math.max(r, x - h)} ${T}C${x - h * 0.5} ${T} ${x - h * 0.62} ${T + d} ${x} ${T + d}C${x + h * 0.62} ${T + d} ${x + h * 0.5} ${T} ${Math.min(w - r, x + h)} ${T}`;
  return `M${r} ${T}${dip}L${w - r} ${T}Q${w} ${T} ${w} ${T + r}Q${w} ${B} ${w - r} ${B}L${r} ${B}Q0 ${B} 0 ${B - r}Q0 ${T} ${r} ${T}Z`;
}

// Panel qayta chizilganda (sahifa yoki til almashganda) shar oxirgi joyidan suriladi
const lastAt = new Map<string, number>();

/** Metall shar va chuqurchani tanlangan bandga silliq suradi; active = -1 — hech biri tanlanmagan */
export function useDock(shape: DockShape, active: number, n: number, memo?: string) {
  const root = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const at = useRef<number | null>(null);

  useEffect(() => {
    let raf = 0;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      const w = root.current?.clientWidth ?? 0;
      if (!w || !path.current) return;
      if (active < 0) {
        path.current.setAttribute("d", dockPath(shape, null, w));
        return;
      }
      const to = (active + 0.5) / n;
      const cur = at.current ?? (memo ? lastAt.get(memo) : undefined) ?? to;
      const x = still || Math.abs(to - cur) < 0.001 ? to : cur + (to - cur) * 0.17;
      at.current = x;
      if (memo) lastAt.set(memo, x);
      const px = shape.pad + x * (w - shape.pad * 2);
      path.current.setAttribute("d", dockPath(shape, px, w));
      if (ball.current) ball.current.style.left = `${px}px`;
      if (x !== to) raf = requestAnimationFrame(step);
    };
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      step();
    });
    if (root.current) ro.observe(root.current);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [shape, active, n, memo]);

  return { root, path, ball };
}
