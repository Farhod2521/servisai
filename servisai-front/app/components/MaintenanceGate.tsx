"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api, type User } from "../lib/api";

type SiteStatus = { maintenance: boolean };

/** Profilaktika rejimi: admin saytni o‘chirsa, mehmonlarga faqat shu sahifa ko‘rinadi.
 *  Adminlar saytni odatdagidek ko‘radi (o‘chirib-yoqish tugmasi Boshqaruv panelida). */
export default function MaintenanceGate({
  user,
  loading,
  onLogin,
  children,
}: {
  user: User | null;
  loading: boolean;
  onLogin: () => void;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<SiteStatus | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<SiteStatus>("/site/status")
        .then((s) => alive && setStatus(s))
        .catch(() => alive && setStatus((prev) => prev ?? { maintenance: false }));
    load();
    // Sayt qayta yoqilganda ochiq turgan sahifa o‘zi qaytadi
    const timer = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  if (status === null) return <div className="min-h-screen" />;
  if (!status.maintenance || user?.is_admin) return <>{children}</>;
  if (loading) return <div className="min-h-screen" />;
  return <MaintenanceScreen onLogin={onLogin} />;
}

const LINE = "PROFILAKTIKA ISHLARI OLIB BORILMOQDA ✦ TEZ ORADA ISHGA TUSHIRILADI ✦ ";

function Ticker({ reverse, className }: { reverse?: boolean; className: string }) {
  const text = LINE.repeat(4);
  return (
    <div className={`overflow-hidden whitespace-nowrap py-4 ${className}`}>
      <div className={`inline-flex ${reverse ? "animate-marquee-reverse" : "animate-marquee"}`}>
        <span className="pr-0">{text}</span>
        <span aria-hidden>{text}</span>
      </div>
    </div>
  );
}

function MaintenanceScreen({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="fixed inset-0 z-[100] flex flex-col overflow-hidden bg-[#070d24] text-white">
      <div className="pointer-events-none absolute -left-40 -top-40 size-[520px] rounded-full bg-blue-600/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 size-[520px] rounded-full bg-violet-600/25 blur-3xl" />

      <Ticker className="-rotate-2 scale-105 bg-brand text-2xl font-extrabold tracking-wide shadow-2xl shadow-blue-600/40 sm:text-4xl" />

      <main className="relative flex flex-1 flex-col items-center justify-center px-6 text-center">
        <div className="relative mb-8 grid size-28 place-items-center">
          <span className="absolute inset-0 animate-ping rounded-full bg-brand/20" />
          <span className="absolute inset-0 rounded-full border-4 border-dashed border-brand/60 animate-[spin_8s_linear_infinite]" />
          <span className="text-6xl animate-[spin_4s_linear_infinite]">⚙️</span>
        </div>
        <h1 className="max-w-4xl text-3xl font-extrabold leading-tight sm:text-5xl md:text-6xl">
          Profilaktika ishlari olib borilmoqda
        </h1>
        <p className="mt-5 max-w-xl text-lg text-blue-100/80 sm:text-xl">
          Tez orada ishga tushiriladi. Noqulaylik uchun uzr so‘raymiz!
        </p>
        <div className="mt-8 flex items-center gap-2" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-3 animate-bounce rounded-full bg-brand" style={{ animationDelay: `${i * 150}ms` }} />
          ))}
        </div>
        <a
          href="https://t.me/Servisaiuz"
          target="_blank"
          rel="noreferrer"
          className="mt-10 rounded-xl bg-white/10 px-6 py-3 text-sm font-semibold ring-1 ring-white/20 transition hover:bg-white/20"
        >
          Savollar bo‘lsa: @Servisaiuz
        </a>
      </main>

      <Ticker reverse className="rotate-2 scale-105 bg-white/10 text-xl font-bold tracking-wide text-blue-100 backdrop-blur sm:text-3xl" />

      <button onClick={onLogin} className="absolute bottom-2 right-3 text-xs text-white/20 transition hover:text-white/60">
        Admin
      </button>
    </div>
  );
}
