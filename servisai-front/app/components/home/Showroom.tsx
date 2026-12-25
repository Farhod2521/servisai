"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useProducts } from "../../lib/products";
import { brandLogo, catalogCategories, formatPrice, isSoldOut, toCatalogProduct } from "../../mahsulotlar/catalog-data";
import type { Product, ProductCategory } from "../../lib/api";
import { ArrowRight, Bolt, Headset, Shield } from "../icons";

// Bo‘limlar rangi (3D yoritish, neon chiziqlar, panel)
export const CAT_COLORS: Record<string, string> = {
  chat: "#34d399",
  design: "#22d3ee",
  code: "#a78bfa",
  office: "#ffb648",
  social: "#38a8ff",
  other: "#ff7ab6",
};

export type ShowItem = {
  key: string;
  name: string;
  logo: ReactNode;
  price: number | null;
  count: number;
  href: string;
  soldOut: boolean;
};
export type ShowGroup = { id: ProductCategory; label: string; icon: ReactNode; color: string; items: ShowItem[] };

/** Mahsulotlar → bo‘limlar → brendlar (eng arzon narx, tariflar soni). Tartib — admin bergan tartib */
export function groupProducts(products: Product[], perGroup = Infinity): ShowGroup[] {
  const groups: ShowGroup[] = [];
  for (const c of catalogCategories) {
    if (c.id === "all") continue;
    const map = new Map<string, ShowItem & { minId: string }>();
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
          minId: p.id,
        });
      } else {
        cur.count += 1;
        if (ok && (cur.price === null || p.price < cur.price)) cur.price = p.price;
        if (ok) cur.soldOut = false;
      }
    }
    const items = [...map.values()].slice(0, perGroup);
    if (items.length) groups.push({ id: c.id as ProductCategory, label: c.label, icon: c.icon, color: CAT_COLORS[c.id] ?? "#22d3ee", items });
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
  const logos = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);

  const sels = groups.map((_, i) => sel[i] ?? 0);
  const g = groups[cat];
  const item = g?.items[sels[cat]];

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
            color: gr.color,
            items: await Promise.all(
              gr.items.map(async (it) => ({
                key: it.key,
                logo: await mod.logoCanvas(byKey.get(`${gr.id}:${it.key}`) ?? null, { name: it.name, color: gr.color }),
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

  const go = (d: number) => {
    if (!g) return;
    const n = g.items.length;
    const s = sels[cat] + d;
    if (s >= n || s < 0) {
      const nc = (cat + (s >= n ? 1 : -1) + groups.length) % groups.length;
      setCat(nc);
      setSel((a) => {
        const b = groups.map((_, i) => a[i] ?? 0);
        b[nc] = s >= n ? 0 : groups[nc].items.length - 1;
        return b;
      });
    } else {
      setSel((a) => {
        const b = groups.map((_, i) => a[i] ?? 0);
        b[cat] = s;
        return b;
      });
    }
  };

  // Barmoq bilan surish va klaviatura
  const swipe = useRef<{ x: number; y: number } | null>(null);

  return (
    <section
      className="keep-light relative isolate overflow-hidden bg-[#02061c] text-[#fff] [--neon:var(--c)]"
      style={{ ["--c" as string]: g?.color ?? "#22d3ee" }}
      aria-label="Servislar vitrinasi"
    >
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
        className="relative h-[calc(100svh-4rem)] max-h-[960px] min-h-[600px] touch-pan-y select-none outline-none"
      >
        {/* WebGL bo‘lmasa yoki yuklanayotganda: tanlangan servis logotipi katta ko‘rinishda */}
        {(failed || !ready) && item && (
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center md:pl-[30%]">
            <div className="absolute size-[520px] rounded-full opacity-30 blur-3xl" style={{ background: "var(--c)" }} />
            <div className="relative size-40 animate-[float-y_4s_ease-in-out_infinite] drop-shadow-[0_0_40px_var(--c)] sm:size-52">{item.logo}</div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#02061c] via-[#02061c]/70 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#02061c]/90 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[55%] bg-gradient-to-r from-[#02061c]/85 via-[#02061c]/40 to-transparent md:block" />

        <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col px-4 pb-32 pt-6 sm:px-6 md:pt-10">
          {/* Sarlavha */}
          <div className="pointer-events-none">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#ffffff14] px-3 py-1 text-xs font-semibold text-[#b9c8f5] ring-1 ring-[#ffffff26] backdrop-blur">
              <span className="size-1.5 animate-pulse rounded-full bg-[var(--c)]" /> servisai.uz · raqamli servislar ombori
            </span>
            <h1 className="mt-4 text-[clamp(2.4rem,7vw,4.6rem)] font-black italic leading-[0.92] tracking-tight">
              AI servislar
              <br />
              <span className="bg-gradient-to-r from-[#ffffff] to-[#9fb7ff] bg-clip-text text-transparent">bir omborda</span>
            </h1>
            <p className="neon-text mt-3 text-lg font-extrabold text-[var(--c)] transition-colors">{g?.label ?? "Yuklanmoqda…"}</p>
          </div>

          {/* Statistika (katta ekranda o‘ng tepada) */}
          <div className="pointer-events-none absolute right-6 top-10 hidden flex-col items-end gap-2 lg:flex">
            {[
              [total ? `${total}+` : "—", "tarif va obuna"],
              [brandsTotal ? String(brandsTotal) : "—", "brend"],
              ["24/7", "yordam"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-2xl bg-[#ffffff0f] px-4 py-2 text-right ring-1 ring-[#ffffff1f] backdrop-blur">
                <b className="block text-xl font-black italic">{v}</b>
                <span className="text-xs text-[#b9c8f5]">{l}</span>
              </div>
            ))}
          </div>

          {/* Tanlangan servis */}
          <div className="mt-auto max-w-md" aria-live="polite">
            {loading || !item ? (
              <div className="h-40 w-72 animate-pulse rounded-3xl bg-[#ffffff0d]" />
            ) : (
              <>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#b9c8f5]">
                  <span className="size-6 overflow-hidden rounded-md">{item.logo}</span>
                  {item.count} ta tarif · {g.label}
                </div>
                <h2 className="mt-2 truncate text-[clamp(2rem,6vw,3.4rem)] font-black italic leading-none tracking-tight">{item.name}</h2>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <p className="mr-2 whitespace-nowrap text-[clamp(1.4rem,4vw,2.2rem)] font-black italic text-[#ffd21f] drop-shadow-[0_0_18px_rgba(255,210,31,.35)]">
                    {item.price !== null ? `${formatPrice(item.price)} so‘mdan` : "Hozircha tugagan"}
                  </p>
                  <Link
                    href={item.href}
                    onClick={() => setPop((p) => p + 1)}
                    className="metal min-h-12 px-6 text-base [clip-path:polygon(6%_0,100%_0,94%_100%,0_100%)]"
                  >
                    Tanlash <ArrowRight className="size-4" />
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Strelkalar */}
        {groups.length > 0 && (
          <>
            <Arrow dir={-1} onClick={() => go(-1)} className="left-2 md:left-[calc(50%-40px)]" />
            <Arrow dir={1} onClick={() => go(1)} className="right-2 md:right-6" />
          </>
        )}

        {/* Bo‘limlar paneli */}
        {groups.length > 0 && <Dock groups={groups} cat={cat} onPick={setCat} />}
      </div>

      {/* Ishonch belgilari */}
      <div className="relative z-10 border-t border-[#82a5ff26] bg-[#02061c]">
        <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-4 py-4 text-sm font-semibold text-[#b9c8f5] sm:justify-between sm:px-6">
          <li className="flex items-center gap-2"><Bolt className="size-4 text-[#ffd21f]" /> To‘lovdan so‘ng tez faollashtirish</li>
          <li className="flex items-center gap-2"><Shield className="size-4 text-[#34d399]" /> 100% ishonchli, kafolat bilan</li>
          <li className="flex items-center gap-2"><Headset className="size-4 text-[#22d3ee]" /> 24/7 qo‘llab-quvvatlash</li>
          <li>
            <Link href="/mahsulotlar" className="flex items-center gap-1.5 text-[#fff] hover:text-[#ffd21f]">
              Barcha mahsulotlar <ArrowRight className="size-4" />
            </Link>
          </li>
        </ul>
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

function Arrow({ dir, onClick, className }: { dir: 1 | -1; onClick: () => void; className: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={dir < 0 ? "Oldingi servis" : "Keyingi servis"}
      className={`absolute top-[46%] z-20 grid h-16 w-14 place-items-center drop-shadow-[0_0_10px_var(--c)] transition active:scale-90 ${className}`}
    >
      <svg viewBox="0 0 110 120" className="size-12">
        <defs>
          <linearGradient id={`mg${dir}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" />
            <stop offset=".45" stopColor="#9aa2ab" />
            <stop offset=".55" stopColor="#5d646d" />
            <stop offset="1" stopColor="#e6e9ec" />
          </linearGradient>
        </defs>
        <path
          d={dir < 0 ? "M78 12 24 60l54 48" : "M32 12 86 60l-54 48"}
          fill="none"
          stroke={`url(#mg${dir})`}
          strokeWidth="17"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** Pastdagi bo‘limlar paneli: tanlangan bo‘lim ustida chuqurcha va metall shar */
function Dock({ groups, cat, onPick }: { groups: ShowGroup[]; cat: number; onPick: (i: number) => void }) {
  const n = groups.length;
  return (
    <div className="absolute bottom-4 left-1/2 z-20 h-[86px] w-[min(94vw,520px)] -translate-x-1/2" role="group" aria-label="Bo‘limlar">
      <svg aria-hidden viewBox="0 0 520 86" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id="dockg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6a7690" />
            <stop offset=".12" stopColor="#26345f" />
            <stop offset=".55" stopColor="#0c1740" />
            <stop offset="1" stopColor="#22305c" />
          </linearGradient>
        </defs>
        <rect x="0" y="22" width="520" height="58" rx="26" fill="url(#dockg)" stroke="rgba(225,235,255,.45)" strokeWidth="1.5" />
      </svg>
      {groups.map((gr, i) => (
        <button
          key={gr.id}
          onClick={() => onPick(i)}
          aria-label={gr.label}
          aria-current={i === cat}
          title={gr.label}
          className="absolute top-[26px] grid h-[54px] place-items-center text-[#c8d4ff] transition hover:text-[#fff]"
          style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%`, opacity: i === cat ? 0 : 1 }}
        >
          <span className="[&_svg]:size-6">{gr.icon}</span>
        </button>
      ))}
      {/* Metall shar tanlangan bo‘lim ustida */}
      <div
        className="pointer-events-none absolute -top-1.5 grid size-[58px] -translate-x-1/2 place-items-center rounded-full transition-[left] duration-500 ease-out"
        style={{
          left: `${((cat + 0.5) / n) * 100}%`,
          background: "radial-gradient(circle at 32% 28%,#fff,#c4cad1 35%,#6b737c 70%,#d9dde2)",
          boxShadow: "0 0 26px var(--c), 0 8px 18px #0009",
        }}
      >
        <span className="grid size-[42px] place-items-center rounded-full bg-[#071038] text-[var(--c)] [&_svg]:size-6">{groups[cat]?.icon}</span>
      </div>
      <p className="pointer-events-none absolute -top-8 left-0 right-0 hidden text-center sm:block text-xs font-bold uppercase tracking-[0.2em] text-[#b9c8f5]">
        {groups[cat]?.label}
      </p>
    </div>
  );
}
