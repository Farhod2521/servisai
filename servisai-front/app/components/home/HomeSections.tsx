"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useProducts } from "../../lib/products";
import { useSupport } from "../SupportLink";
import { ArrowRight, CartFilled, Grid, Headset, Send, Users, Wallet } from "../icons";
import { groupProducts } from "./groups";
import { tr } from "../../lib/i18n";

/** Raqamlar qatori: tariflar, brendlar, yordam */
function Stats({ total, brands }: { total: number; brands: number }) {
  const stats = [
    { icon: <Users className="size-6" />, value: total ? `${total}+` : "—", label: tr("tarif va obuna") },
    { icon: <Grid className="size-6" />, value: brands ? String(brands) : "—", label: tr("brend") },
    { icon: <Headset className="size-6" />, value: "24/7", label: tr("yordam") },
  ];
  return (
    <ul className="grid grid-cols-3 divide-x divide-h-line rounded-3xl bg-h-panel py-5 ring-1 ring-h-line sm:py-7">
      {stats.map((s) => (
        <li key={s.label} className="flex flex-col items-center justify-center gap-2 px-2 text-center sm:flex-row sm:gap-4 sm:text-left">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-h-veil text-h-accent sm:size-14">{s.icon}</span>
          <span>
            <b className="block text-2xl font-black italic leading-none sm:text-3xl">{s.value}</b>
            <span className="mt-1 block text-xs text-h-soft sm:text-sm">{tr(s.label)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Hero ostidagi raqamlar. Brendlar ro‘yxatining o‘zi “Mahsulotlar” sahifasida */
export function StatsBand() {
  const { products } = useProducts();
  const brands = useMemo(() => groupProducts(products ?? []).reduce((n, g) => n + g.items.length, 0), [products]);
  return (
    <section className="keep-light bg-h-bg text-h-ink">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 md:py-12">
        <Stats total={products?.length ?? 0} brands={brands} />
      </div>
    </section>
  );
}

/** Fragment bozori: username, +888 raqam, sovg‘alar */
export function FragmentStrip() {
  const tiles = [
    { tur: "username", icon: "@", title: tr("Username’lar"), text: tr("Qisqa va esda qoladigan Telegram username") },
    { tur: "number", icon: "☎", title: tr("+888 raqamlar"), text: tr("SIM-kartasiz anonim Telegram raqami") },
    { tur: "gift", icon: "🎁", title: tr("Sovg‘alar (NFT)"), text: tr("Noyob kolleksion Telegram sovg‘alari") },
  ];
  return (
    <section className="keep-light bg-h-bg text-h-ink">
      <div className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 md:pb-20">
        <div className="relative overflow-hidden rounded-[2rem] bg-[image:var(--h-card)] p-6 ring-1 ring-h-line sm:p-10">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-72 rounded-full bg-[#a855f7]/25 blur-3xl" />
          <span aria-hidden className="pointer-events-none absolute right-8 top-6 hidden animate-[float-y_5s_ease-in-out_infinite] text-8xl drop-shadow-[0_10px_30px_rgba(255,210,31,.45)] md:block">
            💎
          </span>
          <span className="inline-flex rounded-full bg-h-veil px-3 py-1 text-xs font-bold text-h-accent ring-1 ring-h-line">{tr("Fragment bozori · jonli narxlar")}</span>
          <h2 className="mt-3 max-w-2xl text-[clamp(1.8rem,4.5vw,3rem)] font-black italic leading-none tracking-tight">
            {tr("Telegram username, +888 raqam va sovg‘alar")}
          </h2>
          <p className="mt-3 max-w-xl text-h-ink2">{tr("Narxlar fragment.com’dan jonli olinadi va so‘mda ko‘rsatiladi. Balansdan to‘laysiz — admin o‘tkazib beradi.")}</p>
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <Link
                key={t.tur}
                href={`/mahsulotlar?bolim=fragment&tur=${t.tur}`}
                className="group flex items-center gap-4 rounded-2xl bg-h-veil p-4 ring-1 ring-h-line backdrop-blur transition hover:-translate-y-0.5 hover:bg-h-veil hover:ring-h-accent"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#ffffff] to-[#e4e6ff] text-xl font-black text-[#4f46e5] shadow-lg shadow-[#6366f155]">
                  {t.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block font-extrabold">{tr(t.title)}</b>
                  <small className="text-sm text-h-soft">{tr(t.text)}</small>
                </span>
                <ArrowRight className="size-5 shrink-0 text-h-accent transition group-hover:translate-x-1" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Buyurtma qanday beriladi: ko‘k neon band */
export function OrderBand() {
  const support = useSupport();
  const steps = [
    { icon: <CartFilled className="size-6" />, title: tr("Servisni tanlang"), text: tr("Vitrinadan yoki katalogdan kerakli tarif va muddatni tanlang.") },
    { icon: <Wallet className="size-6" />, title: tr("Balansdan to‘lang"), text: tr("Hisobingizni to‘ldiring — narx so‘mda, yashirin to‘lovlarsiz.") },
    { icon: <Send className="size-6" />, title: tr("Ma’lumotni oling"), text: tr("Servis tez faollashtiriladi, ma’lumotlar sizga yuboriladi.") },
  ];
  return (
    <section id="qanday" className="keep-light scroll-mt-20 relative overflow-hidden bg-[image:var(--h-band)] text-h-ink">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 md:grid-cols-[1.1fr_1fr] md:py-20">
        <div>
          <h2 className="text-[clamp(2rem,5vw,3.2rem)] font-black italic leading-none tracking-tight">{tr("Buyurtma berish — 3 qadam")}</h2>
          <ol className="mt-8 space-y-4">
            {steps.map((s, i) => (
              <li key={s.title} className="flex items-start gap-4">
                <span className="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-h-veil text-h-accent ring-1 ring-h-line">
                  {s.icon}
                  <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-gradient-to-br from-[#4f7cff] to-[#7c5cff] text-xs font-black text-[#fff]">{i + 1}</span>
                </span>
                <span>
                  <b className="block text-lg font-extrabold">{tr(s.title)}</b>
                  <span className="text-h-ink2">{tr(s.text)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-3xl bg-h-panel p-6 shadow-2xl shadow-[#1e2a6b33] ring-1 ring-h-line backdrop-blur sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-h-soft">{tr("Tayyormisiz?")}</p>
          <p className="mt-2 text-3xl font-black italic leading-tight">{tr("Kerakli servisni hoziroq oling")}</p>
          <p className="mt-3 text-h-soft">{tr("Savol bo‘lsa, operatorimiz Telegram’da kun-u tun javob beradi.")}</p>
          <Link href="/mahsulotlar" className="metal mt-6 min-h-13 w-full rounded-xl text-base">
            {tr("Mahsulotlarni ko‘rish")}{" "}<ArrowRight className="size-4" />
          </Link>
          <a
            href={`https://t.me/${support}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 flex min-h-13 items-center justify-center gap-2.5 rounded-xl bg-[#229ed9] font-extrabold text-[#fff] transition hover:brightness-110"
          >
            <Send className="size-5" /> @{support}
          </a>
        </div>
      </div>
    </section>
  );
}
