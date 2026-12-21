"use client";

import { useEffect, useState } from "react";
import { SITE_STATUS_EVENT } from "../components/MaintenanceGate";
import { Power } from "../components/icons";
import { api } from "../lib/api";
import { useDialog } from "../components/Dialogs";

type SiteStatus = { maintenance: boolean };

/** Saytni o‘chirish (profilaktika rejimi) / yoqish — admin menyusi ostidagi karta */
export default function SiteSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<SiteStatus>(`/site/status?t=${Date.now()}`, { cache: "no-store" })
      .then((s) => setOn(!s.maintenance))
      .catch((e: Error) => setError(e.message));
  }, []);

  const { confirm, toast } = useDialog();
  const toggle = async () => {
    if (on === null) return;
    if (
      on &&
      !(await confirm({
        title: "Saytni o‘chirasizmi?",
        message: "Barcha sahifalar o‘rniga «Profilaktika ishlari olib borilmoqda» chiqadi, buyurtmalar to‘xtatiladi. Admin panel ochiq qoladi.",
        confirmText: "Ha, o‘chirish",
        tone: "danger",
      }))
    )
      return;
    setBusy(true);
    setError(null);
    try {
      const s = await api<SiteStatus>("/admin/site/maintenance", { method: "PUT", json: { maintenance: on } });
      setOn(!s.maintenance);
      window.dispatchEvent(new CustomEvent(SITE_STATUS_EVENT, { detail: s.maintenance }));
      toast(s.maintenance ? "Sayt o‘chirildi — profilaktika rejimi" : "Sayt qayta yoqildi ✨", s.maintenance ? "info" : "success");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (on === null && !error) return <div className="h-44 animate-pulse rounded-3xl bg-white" />;

  return (
    <div
      className={`keep-light relative overflow-hidden rounded-3xl p-5 text-white shadow-lg ${
        on ? "bg-gradient-to-br from-[#0b1f5c] via-[#12318f] to-[#1557ff]" : "bg-gradient-to-br from-[#4c0519] via-[#9f1239] to-[#e11d48]"
      }`}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 size-36 rounded-full bg-white/10" />
      <div className="pointer-events-none absolute -bottom-12 -right-4 size-28 rounded-full bg-white/5" />

      <div className="relative flex items-center gap-2">
        <span className="relative flex size-3">
          <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-75 ${on ? "bg-emerald-300" : "bg-rose-200"}`} />
          <span className={`relative inline-flex size-3 rounded-full ${on ? "bg-emerald-400" : "bg-rose-200"}`} />
        </span>
        <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Sayt holati</p>
      </div>
      <p className="relative mt-2 text-lg font-bold">{on ? "Ishlayapti" : "O‘chirilgan"}</p>
      <p className="relative mt-1 text-xs leading-relaxed text-white/75">
        {on
          ? "O‘chirsangiz, saytda «Profilaktika ishlari olib borilmoqda» chiqadi."
          : "Saytda profilaktika sahifasi ko‘rinmoqda, buyurtmalar to‘xtatilgan."}
      </p>
      {error && <p className="relative mt-2 rounded-lg bg-black/20 px-2 py-1 text-xs">{error}</p>}

      <button
        onClick={toggle}
        disabled={busy || on === null}
        className={`relative mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-bold shadow-md transition hover:scale-[1.02] disabled:opacity-60 ${
          on ? "text-rose-600" : "text-emerald-600"
        }`}
      >
        <Power className="size-4" />
        {busy ? "Kuting…" : on ? "Saytni o‘chirish" : "Saytni yoqish"}
      </button>
    </div>
  );
}
