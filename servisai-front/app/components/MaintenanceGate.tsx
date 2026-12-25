"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, type User } from "../lib/api";
import SupportLink, { useSupport } from "./SupportLink";
import { tr } from "../lib/i18n";

type SiteStatus = { maintenance: boolean };

/** Admin panelda holat o‘zgarganda shu hodisa yuboriladi — sahifa darhol yangilanadi */
export const SITE_STATUS_EVENT = "servisai:site-status";

/** Profilaktika rejimi: sayt o‘chirilsa, HAMMA sahifalar o‘rniga profilaktika ekrani chiqadi.
 *  Faqat /admin ochiq qoladi — u yerdan saytni qayta yoqish mumkin. */
export default function MaintenanceGate({
  user,
  onLogin,
  children,
}: {
  user: User | null;
  onLogin: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [status, setStatus] = useState<SiteStatus | null>(null);

  const load = useCallback(
    () =>
      api<SiteStatus>(`/site/status?t=${Date.now()}`, { cache: "no-store" })
        .then(setStatus)
        .catch(() => setStatus((prev) => prev ?? { maintenance: false })),
    [],
  );

  // Har sahifaga o‘tganda, oynaga qaytganda va har 20 soniyada tekshiriladi
  useEffect(() => {
    load();
  }, [load, pathname]);

  useEffect(() => {
    const onEvent = (e: Event) =>
      setStatus({ maintenance: Boolean((e as CustomEvent<boolean>).detail) });
    const onFocus = () => load();
    window.addEventListener(SITE_STATUS_EVENT, onEvent);
    window.addEventListener("focus", onFocus);
    const timer = setInterval(load, 20_000);
    return () => {
      window.removeEventListener(SITE_STATUS_EVENT, onEvent);
      window.removeEventListener("focus", onFocus);
      clearInterval(timer);
    };
  }, [load]);

  if (pathname?.startsWith("/admin")) return <>{children}</>;
  if (status === null) return <div className="min-h-screen" />;
  if (!status.maintenance) return <>{children}</>;
  return (
    <MaintenanceScreen isAdmin={Boolean(user?.is_admin)} onLogin={onLogin} />
  );
}

const LINE =
  "PROFILAKTIKA ISHLARI OLIB BORILMOQDA ✦ TEZ ORADA ISHGA TUSHIRILADI ✦ ";

function Ticker({
  reverse,
  className,
}: {
  reverse?: boolean;
  className: string;
}) {
  const text = tr(LINE).repeat(4);
  return (
    <div className={`overflow-hidden whitespace-nowrap py-3 ${className}`}>
      <div
        className={`inline-flex ${reverse ? "animate-marquee-reverse" : "animate-marquee"}`}
      >
        <span>{text}</span>
        <span aria-hidden>{text}</span>
      </div>
    </div>
  );
}

function MaintenanceScreen({
  isAdmin,
  onLogin,
}: {
  isAdmin: boolean;
  onLogin: () => void;
}) {
  const support = useSupport();
  return (
    <div className="fixed inset-0 z-[90] flex flex-col overflow-y-auto overflow-x-hidden bg-[#070d24] text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 size-[520px] rounded-full bg-blue-600/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 size-[520px] rounded-full bg-violet-600/25 blur-3xl" />

      <Ticker className="-rotate-2 scale-105 bg-[#1557ff] text-xl font-extrabold tracking-wide shadow-2xl shadow-blue-600/40 sm:text-3xl" />

      <main className="relative flex flex-1 flex-col items-center justify-center px-6 py-6 text-center">
        <Mechanic />
        <h1 className="mt-2 max-w-4xl text-3xl font-extrabold leading-tight sm:text-5xl">
          {tr("Profilaktika ishlari olib borilmoqda")}
        </h1>
        <p className="mt-4 max-w-xl text-lg text-blue-100/80 sm:text-xl">
          {tr("Tez orada ishga tushiriladi. Noqulaylik uchun uzr so‘raymiz!")}
        </p>
        <div className="mt-6 flex items-center gap-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-3 animate-bounce rounded-full bg-[#3d74ff]"
              style={{ animationDelay: `${i * 150}ms` }}
            />
          ))}
        </div>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <SupportLink className="rounded-xl bg-white/10 px-6 py-3 text-sm font-semibold ring-1 ring-white/20 transition hover:bg-white/20">
            {tr("Savollar bo‘lsa: @{0}", support)}
          </SupportLink>
          {isAdmin && (
            <Link
              href="/admin"
              className="rounded-xl bg-[#1557ff] px-6 py-3 text-sm font-semibold transition hover:bg-[#0b3fd1]"
            >
              {tr("Admin panel → saytni yoqish")}
            </Link>
          )}
        </div>
      </main>

      <Ticker
        reverse
        className="rotate-2 scale-105 bg-white/10 text-lg font-bold tracking-wide text-blue-100 backdrop-blur sm:text-2xl"
      />

      {!isAdmin && (
        <button
          onClick={onLogin}
          className="absolute bottom-2 right-3 text-xs text-white/20 transition hover:text-white/60"
        >
          Admin
        </button>
      )}
    </div>
  );
}

/** Usta bolg‘a bilan tishli g‘ildirakni tuzatmoqda: bolg‘a uradi, uchqun chiqadi, g‘ildiraklar aylanadi */
function Mechanic() {
  return (
    <svg
      viewBox="0 0 320 220"
      className="h-52 w-auto sm:h-64"
      role="img"
      aria-label={tr("Usta ta’mirlash ishlarini olib bormoqda")}
    >
      {/* Orqadagi aylanuvchi g‘ildiraklar */}
      <g className="mt-gear-slow" style={{ transformOrigin: "250px 62px" }}>
        <Gear cx={250} cy={62} r={30} teeth={10} fill="#1e3a8a" />
        <circle cx={250} cy={62} r={9} fill="#070d24" />
      </g>
      <g className="mt-gear-fast" style={{ transformOrigin: "285px 105px" }}>
        <Gear cx={285} cy={105} r={18} teeth={8} fill="#3d74ff" />
        <circle cx={285} cy={105} r={5} fill="#070d24" />
      </g>

      {/* Yer */}
      <ellipse
        cx={160}
        cy={204}
        rx={140}
        ry={8}
        fill="#ffffff"
        opacity={0.08}
      />

      {/* Sandal (anvil) va ustidagi singan g‘ildirak */}
      <path d="M190 165h70l-8 14h-54z" fill="#475569" />
      <rect x={205} y={179} width={40} height={20} rx={3} fill="#334155" />
      <path d="M180 156h90a6 6 0 0 1 0 12h-90z" fill="#64748b" />
      <g className="mt-gear-hit" style={{ transformOrigin: "225px 140px" }}>
        <Gear cx={225} cy={140} r={17} teeth={8} fill="#f59e0b" />
        <circle cx={225} cy={140} r={6} fill="#78350f" />
      </g>

      {/* Uchqunlar — bolg‘a tekkan paytda */}
      <g className="mt-sparks" style={{ transformOrigin: "212px 124px" }}>
        <path
          d="M212 124l-14-14M212 124l2-20M212 124l18-12M212 124l-20 2M212 124l22 4"
          stroke="#fde047"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <circle cx={196} cy={108} r={2.5} fill="#fde047" />
        <circle cx={232} cy={110} r={2} fill="#fb923c" />
      </g>

      {/* Usta */}
      <g>
        {/* oyoqlar */}
        <rect x={96} y={150} width={14} height={48} rx={6} fill="#1e40af" />
        <rect x={116} y={150} width={14} height={48} rx={6} fill="#1e3a8a" />
        <rect x={90} y={192} width={24} height={9} rx={4} fill="#0f172a" />
        <rect x={114} y={192} width={24} height={9} rx={4} fill="#0f172a" />
        {/* tana (kombinezon) */}
        <rect x={90} y={96} width={46} height={62} rx={14} fill="#2563eb" />
        <rect x={100} y={112} width={26} height={22} rx={4} fill="#1d4ed8" />
        <path
          d="M98 96l8 20M128 96l-8 20"
          stroke="#fbbf24"
          strokeWidth={4}
          strokeLinecap="round"
        />
        {/* chap qo‘l (bo‘sh) */}
        <rect x={80} y={104} width={12} height={40} rx={6} fill="#2563eb" />
        <circle cx={86} cy={146} r={6} fill="#fcd34d" />
        {/* bosh */}
        <circle cx={113} cy={76} r={18} fill="#fcd9b6" />
        <circle cx={119} cy={74} r={2} fill="#0f172a" />
        <path
          d="M115 84q5 3 9 0"
          stroke="#0f172a"
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
        />
        {/* kaska */}
        <path d="M93 72a20 20 0 0 1 40 0z" fill="#facc15" />
        <rect x={89} y={69} width={48} height={7} rx={3.5} fill="#eab308" />
        <rect x={110} y={54} width={6} height={10} rx={2} fill="#eab308" />
      </g>

      {/* O‘ng qo‘l + bolg‘a: yelkadan aylanib uradi */}
      <g className="mt-hammer" style={{ transformOrigin: "132px 104px" }}>
        <rect x={128} y={100} width={46} height={12} rx={6} fill="#2563eb" />
        <circle cx={176} cy={106} r={7} fill="#fcd34d" />
        <rect x={172} y={103} width={40} height={7} rx={3} fill="#92400e" />
        <rect x={204} y={90} width={16} height={32} rx={3} fill="#94a3b8" />
        <rect x={204} y={90} width={16} height={8} rx={2} fill="#cbd5e1" />
      </g>
    </svg>
  );
}

function Gear({
  cx,
  cy,
  r,
  teeth,
  fill,
}: {
  cx: number;
  cy: number;
  r: number;
  teeth: number;
  fill: string;
}) {
  const tooth = r * 0.32;
  return (
    <g fill={fill}>
      <circle cx={cx} cy={cy} r={r} />
      {Array.from({ length: teeth }, (_, i) => (
        <rect
          key={i}
          x={cx - tooth / 2}
          y={cy - r - tooth * 0.8}
          width={tooth}
          height={tooth * 1.4}
          rx={1.5}
          transform={`rotate(${(360 / teeth) * i} ${cx} ${cy})`}
        />
      ))}
    </g>
  );
}
