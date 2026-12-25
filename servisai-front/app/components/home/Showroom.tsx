"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useProducts } from "../../lib/products";
import { brandLogo, catalogCategories, formatPrice, isSoldOut, toCatalogProduct } from "../../mahsulotlar/catalog-data";
import type { Product, ProductCategory } from "../../lib/api";
import { heroMetrics } from "./metrics";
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

const AUTOPLAY_MS = 4500;
const mod = (a: number, n: number) => ((a % n) + n) % n;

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
  // Aylana o‘zi yuradi; foydalanuvchi tugma bosib to‘xtata oladi, ma’lumot ustida tursa vaqtincha kutadi
  const [playing, setPlaying] = useState(true);
  const [hold, setHold] = useState(false);
  const [touched, setTouched] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const waves = useRef<HTMLCanvasElement>(null);
  const logos = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);

  // sel — aylanadagi cheksiz o‘rin raqami, servis esa uning qoldig‘i
  const sels = groups.map((_, i) => sel[i] ?? 0);
  const g = groups[cat];
  const count = g?.items.length ?? 0;
  const current = count ? mod(sels[cat], count) : 0;
  const item = g?.items[current];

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
      });
    });
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  // Strelka va nuqtalar 3D sahna bilan bir xil markazga bog‘lanadi
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const m = heroMetrics(el.clientWidth, el.clientHeight);
      el.style.setProperty("--cx", `${m.cx}px`);
      el.style.setProperty("--sy", `${m.sy}px`);
      el.style.setProperty("--u", `${m.u}px`);
    });
    ro.observe(el);
    return () => ro.disconnect();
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

  const step = (d: number) => pick(cat, sels[cat] + d);
  // Qo‘lda bosilganda avtomatik aylanish boshidan sanaladi
  const go = (d: number) => {
    if (count < 2) return;
    setTouched((v) => v + 1);
    step(d);
  };
  /** Nuqta bosilganda aylananing eng yaqin tomonidan borish */
  const goTo = (i: number) => {
    let d = mod(i - sels[cat], count);
    if (d > count / 2) d -= count;
    go(d);
  };

  const auto = playing && !hold && ready && count > 1;
  useEffect(() => {
    if (!auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => {
      if (document.hidden || scrollY > innerHeight * 0.7) return;
      setSel((a) => {
        const b = [...a];
        b[cat] = (a[cat] ?? 0) + 1;
        return b;
      });
    }, AUTOPLAY_MS);
    return () => clearInterval(id);
  }, [auto, cat, touched]);

  const swipe = useRef<{ x: number; y: number } | null>(null);

  return (
    <section className="keep-light relative isolate overflow-hidden bg-[#030716] text-[#fff]" aria-label="Servislar vitrinasi">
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
        style={{ "--cx": "65%", "--sy": "61%", "--u": "88px" } as CSSProperties}
        className="relative h-[calc(100svh-4rem)] max-h-[900px] min-h-[640px] touch-pan-y select-none outline-none"
      >
        {/* Fon: deyarli qora ko‘k, yorug‘lik faqat vitrina atrofida */}
        <div aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,#020512_0%,#030818_45%,#050b26_100%)]" />
        <canvas ref={waves} aria-hidden className="absolute inset-0 size-full" />

        {/* WebGL bo‘lmasa yoki yuklanayotganda: tanlangan servis katta oq plitkada */}
        {(failed || !ready) && item && (
          <div aria-hidden className="pointer-events-none absolute left-[var(--cx)] top-[var(--sy)]">
            {/* eslint-disable-next-line @next/next/no-img-element -- dekor rasm */}
            <img src="/podium.webp" alt="" className="absolute w-[calc(var(--u)*4.9)] max-w-none -translate-x-1/2 -translate-y-[31%]" />
            <div className="absolute bottom-0 left-0 grid size-[calc(var(--u)*3.3)] -translate-x-1/2 place-items-center rounded-[26%] bg-gradient-to-br from-[#ffffff] to-[#dcdcff] p-[calc(var(--u)*.55)] shadow-[0_0_70px_rgba(109,93,252,.6),inset_-10px_-8px_24px_rgba(124,92,255,.45)]">
              <div className="size-full overflow-hidden rounded-2xl">{item.logo}</div>
            </div>
          </div>
        )}

        <div className="relative z-10 pointer-events-none mx-auto flex h-full max-w-[1440px] flex-col px-4 pb-28 pt-6 sm:px-6 lg:justify-center lg:pb-32 lg:pt-6">
          {/* Sarlavha */}
          <div className="max-w-xl xl:max-w-[680px]">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#0b1238cc] px-4 py-1.5 text-xs font-semibold text-[#e2e8ff] ring-1 ring-[#ffffff26] backdrop-blur sm:text-sm">
              <span className="size-2 rounded-full bg-[#22c55e] shadow-[0_0_10px_#22c55e]" /> servisai.uz — raqamli servislar ombori
            </span>
            <h1 className="mt-[clamp(.9rem,2.6vh,1.75rem)] text-[clamp(2.3rem,min(4.7vw,9vh),4.6rem)] font-black italic leading-[0.98] tracking-tight">
              AI servislar
              <br />
              <span className="relative inline-block bg-gradient-to-r from-[#5cc3ff] via-[#8b8bff] to-[#b06bff] bg-clip-text pr-3 text-transparent">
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
            <p className="mt-[clamp(1rem,3vh,2rem)] max-w-md text-base text-[#b9c3e6] sm:text-lg xl:max-w-[540px] xl:text-xl xl:leading-relaxed">
              Eng so‘nggi sun’iy intellekt modellarini qulay narxlarda va bir joyda foydalaning.
            </p>
            <ul className="mt-[clamp(1rem,3vh,2rem)] hidden flex-wrap gap-x-7 gap-y-3 text-sm font-medium text-[#dbe3ff] sm:flex">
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
          <div className="absolute right-6 top-9 hidden w-[192px] flex-col gap-3.5 xl:flex">
            {[
              [<Users key="u" className="size-5" />, total ? `${total}+` : "—", "tarif va obuna"],
              [<Grid key="g" className="size-5" />, brandsTotal ? String(brandsTotal) : "—", "brend"],
              [<Headset key="h" className="size-5" />, "24/7", "yordam"],
            ].map(([icon, v, l]) => (
              <div key={l as string} className="flex items-center gap-3.5 rounded-2xl bg-[linear-gradient(135deg,#0d1a3ccc,#070d24cc)] px-4 py-3 ring-1 ring-[#7f9bff40]">
                <span className="grid size-11 place-items-center rounded-full bg-[#111d47] text-[#c7d2fe]">{icon}</span>
                <span>
                  <b className="block text-xl font-extrabold italic leading-tight">{v}</b>
                  <span className="text-xs text-[#b6c1e8]">{l}</span>
                </span>
              </div>
            ))}
          </div>

          {/* Tanlangan servis */}
          <div
            className="pointer-events-auto mt-auto max-w-md lg:mt-[clamp(1.25rem,4.6vh,3.25rem)]"
            aria-live={auto ? "off" : "polite"}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHold(true)}
            onPointerLeave={() => setHold(false)}
            onFocus={() => setHold(true)}
            onBlur={() => setHold(false)}
          >
            {loading || !item ? (
              <div className="h-40 w-72 animate-pulse rounded-3xl bg-[#ffffff0d]" />
            ) : (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold text-[#e2e8ff]">
                  <Sparkles className="size-4 text-[#a78bfa]" /> {g.label}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <h2 className="max-w-full truncate pr-3 text-[clamp(2rem,min(5vw,7.4vh),3.7rem)] font-black italic leading-tight tracking-tight">{item.name}</h2>
                  {current === 0 && (
                    <span className="rounded-full bg-[#2a1d5c] px-3 py-1 text-xs font-semibold text-[#e9e3ff] ring-1 ring-[#a78bfa55]">🔥 Eng ommabop</span>
                  )}
                </div>
                <p className="text-[clamp(1.5rem,3.6vw,2.1rem)] font-black italic text-[#ffcf24]">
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
            <RoundArrow dir={-1} onClick={() => go(-1)} className="hidden lg:grid left-[max(8px,calc(var(--cx)-var(--u)*4.5-46px))]" />
            <RoundArrow dir={1} onClick={() => go(1)} className="hidden lg:grid right-[max(8px,calc(100%-var(--cx)-var(--u)*4.5-46px))]" />
            <div className="absolute right-4 top-[calc(var(--sy)+var(--u)*.85)] z-20 flex items-center gap-2 lg:left-[var(--cx)] lg:right-auto lg:top-[calc(var(--sy)+var(--u)*2)] lg:-translate-x-1/2 lg:gap-3">
              <StepButton dir={-1} onClick={() => go(-1)} />
              {g.items.map((it, i) => (
                <button
                  key={it.key}
                  aria-label={it.name}
                  aria-current={i === current}
                  onClick={() => goTo(i)}
                  className={`hidden size-3 rounded-full transition lg:block ${i === current ? "bg-[#fff] shadow-[0_0_10px_#a5b4fc]" : "bg-[#7f8bc4] opacity-70 hover:opacity-100"}`}
                />
              ))}
              {count > 1 && (
                <button
                  onClick={() => setPlaying((v) => !v)}
                  aria-label={playing ? "Aylanishni to‘xtatish" : "Aylanishni davom ettirish"}
                  className="grid size-9 lg:ml-1 lg:size-7 place-items-center rounded-full bg-[#0b1238cc] text-[#c7d2fe] ring-1 ring-[#ffffff26] transition hover:text-[#fff]"
                >
                  <svg aria-hidden viewBox="0 0 24 24" className="size-3.5" fill="currentColor">
                    {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5l11 7-11 7z" />}
                  </svg>
                </button>
              )}
              <StepButton dir={1} onClick={() => go(1)} />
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

/** Telefonda strelkalar plitkalarni yopmasligi uchun vitrina ostida turadi */
function StepButton({ dir, onClick }: { dir: 1 | -1; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-label={dir < 0 ? "Oldingi servis" : "Keyingi servis"}
      className="grid size-9 place-items-center rounded-full bg-[#141c40d9] text-[#fff] ring-1 ring-[#ffffff33] active:scale-90 lg:hidden"
    >
      {dir < 0 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
    </button>
  );
}

function RoundArrow({ dir, onClick, className }: { dir: 1 | -1; onClick: () => void; className: string }) {
  return (
    <button
      onClick={onClick}
      aria-label={dir < 0 ? "Oldingi servis" : "Keyingi servis"}
      className={`absolute top-[calc(var(--sy)-var(--u)*1.2)] z-20 size-11 -translate-y-1/2 place-items-center rounded-full bg-[#141c40d9] text-[#fff] ring-1 ring-[#ffffff33] backdrop-blur transition hover:bg-[#1c2366] hover:ring-[#a5b4fc] active:scale-90 ${className}`}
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
        className="mx-auto flex w-fit max-w-full gap-1 overflow-x-auto rounded-[20px] bg-[#081230d9] p-1.5 ring-1 ring-[#6f8cff4d] backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {groups.map((gr, i) => {
          const active = i === cat;
          return (
            <button
              key={gr.id}
              onClick={() => onPick(i)}
              aria-current={active}
              className={`relative flex shrink-0 flex-1 items-center justify-center gap-2.5 whitespace-nowrap rounded-2xl px-4 py-3 text-sm font-semibold transition lg:px-6 lg:py-4 xl:px-7 xl:text-base [&_svg]:size-5 ${
                active
                  ? "bg-gradient-to-b from-[#0d2a6b] to-[#10409a] text-[#fff] shadow-[0_0_22px_rgba(59,130,246,.55),inset_0_0_0_1.5px_#5aa9ff,inset_0_-10px_22px_rgba(70,150,255,.4)]"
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
