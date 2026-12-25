"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useProducts } from "../../lib/products";
import { brandLogo, catalogCategories, formatPrice, isSoldOut, toCatalogProduct } from "../../mahsulotlar/catalog-data";
import type { Product, ProductCategory } from "../../lib/api";
import { ArrowRight, Bolt, ChevronLeft, ChevronRight, Grid, Headset, Layers, Play, Shield, Sparkles, Users } from "../icons";

export type ShowItem = {
  key: string;
  name: string;
  logo: ReactNode;
  price: number | null;
  count: number;
  href: string;
  soldOut: boolean;
};
export type ShowGroup = { id: ProductCategory; label: string; icon: ReactNode; items: ShowItem[] };

/** Mahsulotlar → bo‘limlar → brendlar (eng arzon narx, tariflar soni). Tartib — admin bergan tartib */
export function groupProducts(products: Product[], perGroup = Infinity): ShowGroup[] {
  const groups: ShowGroup[] = [];
  for (const c of catalogCategories) {
    if (c.id === "all") continue;
    const map = new Map<string, ShowItem>();
    for (const raw of products) {
      if (raw.category !== c.id) continue;
      const p = toCatalogProduct(raw);
      const k = p.brand ?? p.id;
      const cur = map.get(k);
      const ok = !isSoldOut(p);
      if (!cur) {
        map.set(k, {
          key: k,
          name: p.brand ?? p.name,
          logo: p.brand ? brandLogo(p.brand, p.logo_url) : p.logo,
          price: ok ? p.price : null,
          count: 1,
          href: p.brand ? `/mahsulotlar?brend=${encodeURIComponent(p.brand)}` : `/mahsulotlar/${p.id}`,
          soldOut: !ok,
        });
      } else {
        cur.count += 1;
        if (ok && (cur.price === null || p.price < cur.price)) cur.price = p.price;
        if (ok) cur.soldOut = false;
      }
    }
    const items = [...map.values()].slice(0, perGroup);
    if (items.length) groups.push({ id: c.id as ProductCategory, label: c.label, icon: c.icon, items });
  }
  return groups;
}

type World = { update: (s: { cat: number; sel: number[]; pop: number }) => void; dispose: () => void };

export default function Showroom() {
  const { products, loading } = useProducts();
  const groups = useMemo(() => groupProducts(products ?? [], 10), [products]);
  const total = products?.length ?? 0;
  const brandsTotal = useMemo(() => groupProducts(products ?? []).reduce((s, g) => s + g.items.length, 0), [products]);

  const [cat, setCat] = useState(0);
  const [sel, setSel] = useState<number[]>([]);
  const [pop, setPop] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const waves = useRef<HTMLCanvasElement>(null);
  const logos = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);

  const sels = groups.map((_, i) => sel[i] ?? 0);
  const g = groups[cat];
  const item = g?.items[sels[cat]];

  // Orqa fondagi harakatlanuvchi to‘lqinlar
  useEffect(() => {
    const c = waves.current;
    if (!c) return;
    let stop: (() => void) | undefined;
    let alive = true;
    import("./waves").then((m) => {
      if (!alive) return;
      stop = m.startWaves(c, {
        still: matchMedia("(prefers-reduced-motion: reduce)").matches,
        domeX: () => (c.clientWidth / c.clientHeight > 1.05 ? 0.66 : 0.5),
      });
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  // 3D sahna: mahsulotlar yuklangach bir marta quriladi (three.js alohida yuklanadi)
  useEffect(() => {
    if (!groups.length || !stage.current) return;
    let alive = true;
    let w: World | null = null;
    (async () => {
      try {
        const test = document.createElement("canvas");
        if (!(test.getContext("webgl2") || test.getContext("webgl"))) throw new Error("WebGL yo‘q");
        const mod = await import("./showroom3d");
        await document.fonts?.ready;
        const hosts = logos.current?.querySelectorAll<HTMLElement>("[data-logo]") ?? [];
        const byKey = new Map([...hosts].map((h) => [h.dataset.logo!, h]));
        const data = await Promise.all(
          groups.map(async (gr) => ({
            items: await Promise.all(
              gr.items.map(async (it) => ({
                key: it.key,
                logo: await mod.logoCanvas(byKey.get(`${gr.id}:${it.key}`) ?? null, { name: it.name }),
              })),
            ),
          })),
        );
        if (!alive || !stage.current) return;
        w = mod.createWorld(stage.current, data, { still: matchMedia("(prefers-reduced-motion: reduce)").matches });
        world.current = w;
        setReady(true);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
      w?.dispose();
      world.current = null;
      setReady(false);
    };
  }, [groups]);

  useEffect(() => {
    world.current?.update({ cat, sel: sels, pop });
  });

  const pick = (ci: number, s: number) =>
    setSel((a) => {
      const b = groups.map((_, i) => a[i] ?? 0);
      b[ci] = s;
      return b;
    });

  const go = (d: number) => {
    if (!g) return;
    const n = g.items.length;
    const s = sels[cat] + d;
    if (s >= n || s < 0) {
      const nc = (cat + (s >= n ? 1 : -1) + groups.length) % groups.length;
      setCat(nc);
      pick(nc, s >= n ? 0 : groups[nc].items.length - 1);
    } else pick(cat, s);
  };

  const swipe = useRef<{ x: number; y: number } | null>(null);

  return (
    <section className="keep-light relative isolate overflow-hidden bg-[#050a24] text-[#fff]" aria-label="Servislar vitrinasi">
      <div
        ref={stage}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(1);
          else if (e.key === "ArrowLeft") go(-1);
        }}
        onPointerDown={(e) => {
          if (!(e.target as HTMLElement).closest("a,button")) swipe.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(e.clientY - s.y)) go(dx < 0 ? 1 : -1);
        }}
        className="relative h-[calc(100svh-4rem)] max-h-[900px] min-h-[640px] touch-pan-y select-none outline-none"
      >
        {/* Fon: chuqur ko‘k-binafsha, harakatlanuvchi lentalar */}
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(ellipse_at_70%_45%,#1b1f6b_0%,#0a0f3a_40%,#050a24_75%)]" />
        <canvas ref={waves} aria-hidden className="absolute inset-0 size-full" />

        {/* WebGL bo‘lmasa yoki yuklanayotganda: tanlangan servis katta oq plitkada */}
        {(failed || !ready) && item && (
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center md:pl-[34%]">
            <div className="absolute size-[460px] rounded-full bg-[#6d5dfc] opacity-25 blur-3xl md:left-[52%]" />
            <div className="relative flex flex-col items-center">
              <div className="relative z-10 grid size-44 animate-[float-y_4s_ease-in-out_infinite] place-items-center rounded-[2.4rem] bg-gradient-to-br from-[#ffffff] to-[#e4e6ff] p-7 shadow-[0_0_60px_rgba(109,93,252,.55)] sm:size-56">
                <div className="size-full overflow-hidden rounded-2xl">{item.logo}</div>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- dekor rasm */}
              <img src="/podium.png" alt="" className="-mt-16 w-[340px] max-w-none sm:-mt-20 sm:w-[440px]" />
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-y-0 left-0 z-[1] hidden w-1/2 bg-gradient-to-r from-[#050a24]/80 to-transparent md:block" />

        <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col px-4 pb-28 pt-6 sm:px-6 md:pt-10">
          {/* Sarlavha */}
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#0b1238cc] px-4 py-1.5 text-xs font-semibold text-[#e2e8ff] ring-1 ring-[#ffffff26] backdrop-blur sm:text-sm">
              <span className="size-2 rounded-full bg-[#22c55e] shadow-[0_0_10px_#22c55e]" /> servisai.uz — raqamli servislar ombori
            </span>
            <h1 className="mt-5 text-[clamp(2.4rem,6.4vw,4.4rem)] font-black italic leading-[0.98] tracking-tight">
              AI servislar
              <br />
              <span className="relative inline-block bg-gradient-to-r from-[#60a5fa] via-[#818cf8] to-[#c084fc] bg-clip-text pr-2 text-transparent">
                bir platformada
                <svg aria-hidden viewBox="0 0 300 16" preserveAspectRatio="none" className="absolute -bottom-2 right-0 h-3 w-3/5">
                  <defs>
                    <linearGradient id="swoosh" x1="0" x2="1">
                      <stop offset="0" stopColor="#818cf8" stopOpacity="0" />
                      <stop offset=".5" stopColor="#818cf8" />
                      <stop offset="1" stopColor="#c084fc" />
                    </linearGradient>
                  </defs>
                  <path d="M2 12 Q150 2 298 9" fill="none" stroke="url(#swoosh)" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>
            </h1>
            <p className="mt-6 max-w-md text-base text-[#c7d0f0] sm:text-lg">
              Eng so‘nggi sun’iy intellekt modellarini qulay narxlarda va bir joyda foydalaning.
            </p>
            <ul className="mt-5 hidden flex-wrap gap-x-7 gap-y-3 text-sm font-medium text-[#dbe3ff] sm:flex">
              {[
                [<Bolt key="b" className="size-4" />, "Tez va barqaror"],
                [<Shield key="s" className="size-4" />, "Xavfsiz to‘lov"],
                [<Layers key="l" className="size-4" />, "Keng tanlov"],
              ].map(([icon, label]) => (
                <li key={label as string} className="flex items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-full bg-[#ffffff0f] text-[#a5b4fc] ring-1 ring-[#ffffff26]">{icon}</span>
                  {label}
                </li>
              ))}
            </ul>
          </div>

          {/* Statistika */}
          <div className="absolute right-6 top-10 hidden w-48 flex-col gap-3 lg:flex">
            {[
              [<Users key="u" className="size-5" />, total ? `${total}+` : "—", "tarif va obuna"],
              [<Grid key="g" className="size-5" />, brandsTotal ? String(brandsTotal) : "—", "brend"],
              [<Headset key="h" className="size-5" />, "24/7", "yordam"],
            ].map(([icon, v, l]) => (
              <div key={l as string} className="flex items-center gap-3.5 rounded-2xl bg-[#0b1238b3] px-4 py-3 ring-1 ring-[#8ea2ff33] backdrop-blur">
                <span className="grid size-10 place-items-center rounded-xl bg-[#ffffff0d] text-[#c7d2fe] ring-1 ring-[#ffffff1f]">{icon}</span>
                <span>
                  <b className="block text-xl font-extrabold leading-tight">{v}</b>
                  <span className="text-xs text-[#b6c1e8]">{l}</span>
                </span>
              </div>
            ))}
          </div>

          {/* Tanlangan servis */}
          <div className="mt-auto max-w-md" aria-live="polite">
            {loading || !item ? (
              <div className="h-40 w-72 animate-pulse rounded-3xl bg-[#ffffff0d]" />
            ) : (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold text-[#e2e8ff]">
                  <Sparkles className="size-4 text-[#a78bfa]" /> {g.label}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <h2 className="truncate text-[clamp(2.1rem,5.5vw,3.3rem)] font-black italic leading-tight tracking-tight">{item.name}</h2>
                  {sels[cat] === 0 && (
                    <span className="rounded-full bg-[#2a1d5c] px-3 py-1 text-xs font-semibold text-[#e9e3ff] ring-1 ring-[#a78bfa55]">🔥 Eng ommabop</span>
                  )}
                </div>
                <p className="text-[clamp(1.5rem,3.6vw,2.1rem)] font-black italic text-[#ffcf3f] drop-shadow-[0_0_16px_rgba(255,200,60,.3)]">
                  {item.price !== null ? `${formatPrice(item.price)} so‘mdan` : "Hozircha tugagan"}
                </p>
                <div className="mt-4 flex gap-2.5 sm:mt-5 sm:gap-3">
                  <Link href={item.href} onClick={() => setPop((p) => p + 1)} className="btn-glow min-h-12 shrink-0 rounded-full px-6 text-sm sm:px-8 sm:text-base">
                    Tanlash <ArrowRight className="size-4" />
                  </Link>
                  <a
                    href="#qanday"
                    className="inline-flex min-h-12 items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold sm:px-6 text-[#e2e8ff] ring-1 ring-[#ffffff40] transition hover:bg-[#ffffff12]"
                  >
                    <Play className="size-4" /> Qanday ishlaydi?
                  </a>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Strelkalar va sahifa nuqtalari */}
        {g && (
          <>
            <RoundArrow dir={-1} onClick={() => go(-1)} className="left-3 md:left-[calc(50%-28px)]" />
            <RoundArrow dir={1} onClick={() => go(1)} className="right-3 lg:right-6" />
            <div className="absolute bottom-28 left-[66%] z-20 hidden -translate-x-1/2 gap-2.5 md:flex">
              {g.items.slice(0, 8).map((it, i) => (
                <button
                  key={it.key}
                  aria-label={it.name}
                  onClick={() => pick(cat, i)}
                  className={`size-2.5 rounded-full transition ${i === sels[cat] ? "bg-[#fff] shadow-[0_0_8px_#fff]" : "bg-[#ffffff4d] hover:bg-[#ffffff99]"}`}
                />
              ))}
            </div>
          </>
        )}

        {/* Bo‘limlar paneli */}
        {groups.length > 0 && <CategoryBar groups={groups} cat={cat} onPick={setCat} />}
      </div>

      {/* 3D uchun logotiplar manbai (ko‘rinmaydi) */}
      <div ref={logos} aria-hidden className="pointer-events-none fixed -left-[9999px] top-0">
        {groups.flatMap((gr) =>
          gr.items.map((it) => (
            <div key={`${gr.id}:${it.key}`} data-logo={`${gr.id}:${it.key}`} className="size-64 text-[64px]">
              {it.logo}
            </div>
          )),
        )}
      </div>
    </section>
  );
}

function RoundArrow({ dir, onClick, className }: { dir: 1 | -1; onClick: () => void; className: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={dir < 0 ? "Oldingi servis" : "Keyingi servis"}
      className={`absolute top-1/2 z-20 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-[#0b1238b3] text-[#fff] ring-1 ring-[#ffffff33] backdrop-blur transition hover:bg-[#1c2366] hover:ring-[#a5b4fc] active:scale-90 ${className}`}
    >
      {dir < 0 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
    </button>
  );
}

/** Pastdagi bo‘limlar paneli: shisha fon, yozuvli tugmalar, tanlangani nurli ramkada */
function CategoryBar({ groups, cat, onPick }: { groups: ShowGroup[]; cat: number; onPick: (i: number) => void }) {
  return (
    <div className="absolute inset-x-0 bottom-5 z-20 px-3">
      <div
        role="group"
        aria-label="Bo‘limlar"
        className="mx-auto flex max-w-5xl gap-1 overflow-x-auto rounded-2xl bg-[#0b1238cc] p-1.5 ring-1 ring-[#8ea2ff40] backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {groups.map((gr, i) => {
          const active = i === cat;
          return (
            <button
              key={gr.id}
              onClick={() => onPick(i)}
              aria-current={active}
              className={`relative flex shrink-0 flex-1 items-center justify-center gap-2.5 whitespace-nowrap rounded-xl px-4 py-3 text-sm font-semibold transition [&_svg]:size-5 ${
                active
                  ? "bg-gradient-to-b from-[#1e3a8a] to-[#172064] text-[#fff] shadow-[0_0_24px_rgba(59,130,246,.55),inset_0_0_0_1.5px_#60a5fa]"
                  : "text-[#cdd6f6] hover:bg-[#ffffff0d] hover:text-[#fff]"
              }`}
            >
              {gr.icon}
              {gr.label}
              {i < groups.length - 1 && !active && i + 1 !== cat && (
                <span aria-hidden className="absolute -right-0.5 top-1/2 hidden h-6 w-px -translate-y-1/2 bg-[#ffffff1f] md:block" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
