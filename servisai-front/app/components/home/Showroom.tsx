"use client";

import localFont from "next/font/local";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProducts } from "../../lib/products";
import { useShowroomLogos } from "../../lib/showroom";
import { formatPrice } from "../../mahsulotlar/catalog-data";
import { ArrowRight, Bolt, Headset, Shield } from "../icons";
import { groupProducts, showcaseGroups, type ShowGroup } from "./groups";
import { tr } from "../../lib/i18n";

// Ombor sarlavhalari uchun qalin kursiv (Inter 900). Fayl loyiha ichida: build internetga bog‘lanmaydi
const inter = localFont({ src: "../../fonts/inter-italic-900.woff2", weight: "900", style: "italic", display: "swap" });
const interCyr = localFont({
  src: "../../fonts/inter-italic-900-cyrillic.woff2",
  weight: "900",
  style: "italic",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
});
const SHOW_FONT = `${interCyr.style.fontFamily}, ${inter.style.fontFamily}`;
const showText = "font-[family-name:var(--show-font)] font-black italic";
const AUTOPLAY_MS = 4500;

type World = { update: (s: { cat: number; sel: number[]; pop: number }) => void; dispose: () => void };

export default function Showroom() {
  const { products, loading } = useProducts();
  const custom = useShowroomLogos();
  const groups = useMemo(() => (products && custom ? showcaseGroups(groupProducts(products), custom) : []), [products, custom]);
  const [cat, setCat] = useState(0);
  const [sel, setSel] = useState<number[]>([]);
  const [pop, setPop] = useState(0);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [opened, setOpened] = useState(false); // ombor eshigi ochilib bo‘ldi
  // Konveyer o‘zi yuradi: tugma bilan to‘xtatiladi, ma’lumot ustida turilsa kutadi
  const [playing, setPlaying] = useState(true);
  const [hold, setHold] = useState(false);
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
    let door: ReturnType<typeof setTimeout> | undefined;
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
            label: tr(gr.label),
            color: gr.color,
            items: await Promise.all(
              gr.items.map(async (it) => ({
                key: it.key,
                logo: await mod.logoCanvas(byKey.get(`${gr.id}:${it.key}`) ?? null, { name: it.name }),
              })),
            ),
          })),
        );
        if (!alive || !stage.current) return;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        await document.fonts?.load(`italic 900 40px ${SHOW_FONT}`, "AБ");
        const made = await mod.createWorld(stage.current, data, { still, font: SHOW_FONT });
        if (!alive) return made.dispose();
        w = made;
        world.current = w;
        setReady(true);
        door = setTimeout(() => setOpened(true), made.intro * 1000);
      } catch {
        if (!alive) return;
        setFailed(true);
        setOpened(true);
      }
    })();
    return () => {
      alive = false;
      clearTimeout(door);
      w?.dispose();
      world.current = null;
      setReady(false);
      setOpened(false);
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

  // Avtomatik yurish: oxirgi servisdan keyin navbatdagi bo‘limga o‘tadi. Qo‘lda bosilsa, vaqt qaytadan sanaladi
  const auto = playing && !hold && opened;
  const next = useRef(() => {});
  useEffect(() => {
    next.current = () => go(1);
  });
  useEffect(() => {
    if (!auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setTimeout(function tick() {
      if (!document.hidden && scrollY < innerHeight * 0.7) next.current();
      else timer = setTimeout(tick, AUTOPLAY_MS);
    }, AUTOPLAY_MS);
    let timer: ReturnType<typeof setTimeout> | undefined;
    return () => {
      clearTimeout(id);
      clearTimeout(timer);
    };
  }, [auto, cat, sel]);

  // Barmoq bilan surish va klaviatura
  const swipe = useRef<{ x: number; y: number } | null>(null);

  return (
    <section
      className="keep-light relative isolate overflow-hidden bg-[#02061c] text-[#fff] [--neon:var(--c)]"
      style={{ ["--c" as string]: g?.color ?? "#22d3ee", ["--show-font" as string]: SHOW_FONT }}
      aria-label={tr("Servislar vitrinasi")}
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
        className="relative h-[calc(100svh-4rem)] max-h-[1100px] min-h-[600px] touch-pan-y select-none outline-none"
      >
        {/* WebGL bo‘lmasa yoki yuklanayotganda: tanlangan servis logotipi katta ko‘rinishda */}
        {(failed || !ready) && item && (
          <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center md:pl-[30%]">
            <div className="absolute size-[520px] rounded-full opacity-30 blur-3xl" style={{ background: "var(--c)" }} />
            <div className="relative size-40 animate-[float-y_4s_ease-in-out_infinite] drop-shadow-[0_0_40px_var(--c)] sm:size-52">{item.logo}</div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[52%] bg-[linear-gradient(transparent,rgba(2,6,28,.9)_62%)] md:h-[36%]" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#02061c]/80 to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[42%] bg-gradient-to-r from-[#02061c]/70 to-transparent md:block" />

        <div className="pointer-events-none relative z-10 mx-auto flex h-full max-w-[1440px] flex-col px-4 pb-28 pt-5 sm:px-6 md:pb-32 md:pt-10">
          {/* Sarlavha */}
          <div className="pointer-events-none">
            <h1 className={`${showText} text-[clamp(2.15rem,9vw,4rem)] leading-[0.95] tracking-[-0.03em]`}>
              ServisAI
              <br />
              {tr("ombori")}
            </h1>
            <p className="neon-text mt-2.5 text-lg font-extrabold text-[var(--c)] transition-colors">{tr(g?.label) ?? tr("Yuklanmoqda…")}</p>
          </div>

          {/* Tanlangan servis */}
          <div
            className="pointer-events-auto mt-auto max-w-lg"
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
                <h2 className={`${showText} truncate pb-1 pr-2 text-[clamp(2rem,8.6vw,3.4rem)] leading-none tracking-[-0.03em]`}>{item.name}</h2>
                <p className="mt-1 font-semibold text-[#b9c8f5]">{tr("{0} ta tarif", item.count)}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-3">
                  <p className={`${showText} mr-2 whitespace-nowrap text-[clamp(1.35rem,5.9vw,2.5rem)] tracking-[-0.02em] text-[#ffd21f]`}>
                    {item.price !== null ? tr("{0} so‘mdan", formatPrice(item.price)) : tr("Hozircha tugagan")}
                  </p>
                  <Link
                    href={item.href}
                    onClick={() => setPop((p) => p + 1)}
                    className="metal min-h-[54px] px-6 text-lg [clip-path:polygon(5%_0,100%_0,95%_100%,0_100%)]"
                  >
                    {tr("Tanlash")}{" "}<ArrowRight className="size-4" />
                  </Link>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Strelkalar */}
        {groups.length > 0 && (
          <>
            <Arrow dir={-1} onClick={() => go(-1)} className={`left-0 md:left-[calc(50%-90px)] ${opened ? "" : "invisible opacity-0"}`} />
            <Arrow dir={1} onClick={() => go(1)} className={`right-0 md:right-6 ${opened ? "" : "invisible opacity-0"}`} />
            <button
              onClick={() => setPlaying((v) => !v)}
              aria-label={playing ? tr("Aylanishni to‘xtatish") : tr("Aylanishni davom ettirish")}
              className="absolute bottom-7 right-6 z-20 hidden size-11 place-items-center rounded-full bg-[#071038cc] text-[#c8d4ff] ring-1 ring-[#ffffff33] transition hover:text-[#fff] lg:grid"
            >
              <svg aria-hidden viewBox="0 0 24 24" className="size-4.5" fill="currentColor">
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5l11 7-11 7z" />}
              </svg>
            </button>
          </>
        )}

        {/* Bo‘limlar paneli */}
        {groups.length > 0 && <Dock groups={groups} cat={cat} onPick={setCat} />}
      </div>

      {/* Ishonch belgilari */}
      <div className="relative z-10 border-t border-[#82a5ff26] bg-[#02061c]">
        <ul className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-4 py-4 text-sm font-semibold text-[#b9c8f5] sm:justify-between sm:px-6">
          <li className="flex items-center gap-2"><Bolt className="size-4 text-[#ffd21f]" />{" "}{tr("To‘lovdan so‘ng tez faollashtirish")}</li>
          <li className="flex items-center gap-2"><Shield className="size-4 text-[#34d399]" />{" "}{tr("100% ishonchli, kafolat bilan")}</li>
          <li className="flex items-center gap-2"><Headset className="size-4 text-[#22d3ee]" />{" "}{tr("24/7 qo‘llab-quvvatlash")}</li>
          <li>
            <Link href="/mahsulotlar" className="flex items-center gap-1.5 text-[#fff] hover:text-[#ffd21f]">
              {tr("Barcha mahsulotlar")}{" "}<ArrowRight className="size-4" />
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
      aria-label={dir < 0 ? tr("Oldingi servis") : tr("Keyingi servis")}
      className={`absolute top-[43%] z-20 grid h-16 w-14 place-items-center drop-shadow-[0_0_10px_var(--c)] transition active:scale-90 ${className}`}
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

/** Shar ostida chuqurchasi bor panel shakli; x — shar markazi, w — panel eni */
function notch(x: number, w: number) {
  const T0 = 22, B = 80, r = 26, h = 48, d = 36;
  return `M${r} ${T0}L${Math.max(r, x - h)} ${T0}C${x - h * 0.5} ${T0} ${x - h * 0.62} ${T0 + d} ${x} ${T0 + d}C${x + h * 0.62} ${T0 + d} ${x + h * 0.5} ${T0} ${Math.min(w - r, x + h)} ${T0}L${w - r} ${T0}Q${w} ${T0} ${w} ${T0 + r}Q${w} ${B} ${w - r} ${B}L${r} ${B}Q0 ${B} 0 ${B - r}Q0 ${T0} ${r} ${T0}Z`;
}

/** Pastdagi bo‘limlar paneli: tanlangan bo‘lim ustida metall shar, u bilan birga chuqurcha ham suriladi */
function Dock({ groups, cat, onPick }: { groups: ShowGroup[]; cat: number; onPick: (i: number) => void }) {
  const n = groups.length;
  const root = useRef<HTMLDivElement>(null);
  const path = useRef<SVGPathElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const at = useRef<number | null>(null);

  useEffect(() => {
    let raf = 0;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      const w = root.current?.clientWidth ?? 0;
      if (!w || !path.current || !ball.current) return;
      const to = (cat + 0.5) / n;
      const cur = at.current ?? to;
      const x = still || Math.abs(to - cur) < 0.001 ? to : cur + (to - cur) * 0.17;
      at.current = x;
      path.current.setAttribute("d", notch(x * w, w));
      ball.current.style.left = `${x * w}px`;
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
  }, [cat, n]);

  return (
    <div ref={root} className="absolute bottom-3 left-1/2 z-20 h-[86px] w-[min(94vw,520px)] -translate-x-1/2" role="group" aria-label={tr("Bo‘limlar")}>
      <svg aria-hidden className="absolute inset-0 size-full overflow-visible">
        <defs>
          <linearGradient id="dockg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6a7690" />
            <stop offset=".12" stopColor="#26345f" />
            <stop offset=".55" stopColor="#0c1740" />
            <stop offset="1" stopColor="#22305c" />
          </linearGradient>
        </defs>
        <path ref={path} fill="url(#dockg)" stroke="rgba(225,235,255,.55)" strokeWidth="1.5" />
      </svg>
      {groups.map((gr, i) => (
        <button
          key={gr.id}
          onClick={() => onPick(i)}
          aria-label={tr(gr.label)}
          aria-current={i === cat}
          title={tr(gr.label)}
          className="absolute top-[26px] grid h-[54px] place-items-center text-[#c8d4ff] transition hover:text-[#fff]"
          style={{ left: `${(i / n) * 100}%`, width: `${100 / n}%`, opacity: i === cat ? 0 : 1 }}
        >
          <span className="[&_svg]:size-7">{gr.icon}</span>
        </button>
      ))}
      <div
        ref={ball}
        className="pointer-events-none absolute -top-1.5 grid size-[58px] -translate-x-1/2 place-items-center rounded-full"
        style={{
          background: "radial-gradient(circle at 32% 28%,#fff,#c4cad1 35%,#6b737c 70%,#d9dde2)",
          boxShadow: "0 0 26px var(--c), 0 8px 18px #0009",
        }}
      >
        <span className="grid size-[42px] place-items-center rounded-full bg-[#071038] text-[var(--c)] [&_svg]:size-6">{groups[cat]?.icon}</span>
      </div>
    </div>
  );
}
