"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useProducts } from "../../lib/products";
import { formatPrice } from "../../mahsulotlar/catalog-data";
import { useSupport } from "../SupportLink";
import { ArrowRight, CartFilled, Send, Wallet } from "../icons";
import { groupProducts } from "./Showroom";

const PER_BAY = 6;

/** “Ombordagi barcha servislar”: bo‘limlar ustunlarda, har birida brendlar va eng arzon narx */
export function PriceBoard() {
  const { products, loading } = useProducts();
  const groups = useMemo(() => groupProducts(products ?? []), [products]);

  return (
    <section id="narxlar" className="keep-light relative scroll-mt-20 bg-[#040b2e] text-[#fff]">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-40 top-20 size-[30rem] rounded-full bg-[#1d4ed8]/20 blur-3xl" />
        <div className="absolute -right-40 bottom-0 size-[28rem] rounded-full bg-[#7c3aed]/15 blur-3xl" />
      </div>
      <div className="relative mx-auto max-w-7xl px-4 py-16 sm:px-6 md:py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-[clamp(2rem,5vw,3.2rem)] font-black italic leading-none tracking-tight">Ombordagi barcha servislar</h2>
            <p className="mt-3 max-w-xl text-[#b9c8f5]">Narxlar so‘mda, eng arzon tarifdan. Brendni bosing — barcha tariflari ochiladi.</p>
          </div>
          <Link href="/mahsulotlar" className="metal min-h-11 rounded-xl px-5 text-sm">
            Katalogni ochish <ArrowRight className="size-4" />
          </Link>
        </div>

        <div className="mt-10 gap-x-14 md:columns-2">
          {loading
            ? [0, 1, 2, 3].map((i) => <div key={i} className="mb-10 h-72 break-inside-avoid animate-pulse rounded-3xl bg-[#ffffff0a]" />)
            : groups.map((g) => (
                <div key={g.id} className="mb-12 break-inside-avoid">
                  <div className="flex items-center justify-between gap-3 border-b-4 pb-2.5" style={{ borderColor: g.color }}>
                    <h3 className="flex items-center gap-2.5 text-xl font-extrabold">
                      <span className="[&_svg]:size-5" style={{ color: g.color }}>{g.icon}</span>
                      {g.label}
                    </h3>
                    <span className="text-xs font-semibold text-[#b9c8f5]">{g.items.length} ta brend</span>
                  </div>
                  {g.items.slice(0, PER_BAY).map((it) => (
                    <Link
                      key={it.key}
                      href={it.href}
                      className={`group grid min-h-[68px] grid-cols-[42px_1fr_auto_44px] items-center gap-3 border-b border-[#82a5ff2e] py-2 transition hover:bg-[#ffffff08] ${it.soldOut ? "opacity-50" : ""}`}
                    >
                      <span className="size-10 overflow-hidden rounded-xl text-[10px]">{it.logo}</span>
                      <span className="min-w-0">
                        <b className="block truncate font-extrabold leading-tight">{it.name}</b>
                        <small className="text-sm text-[#b9c8f5]">{it.soldOut ? "Hozircha tugagan" : `${it.count} ta tarif`}</small>
                      </span>
                      <span className="whitespace-nowrap text-right text-lg font-black italic text-[#ffd21f]">
                        {it.price !== null ? `${formatPrice(it.price)} dan` : "—"}
                      </span>
                      <span
                        className="metal size-11 rounded-full text-xl not-italic transition group-hover:scale-105"
                        style={{ ["--neon" as string]: g.color }}
                        aria-hidden
                      >
                        +
                      </span>
                    </Link>
                  ))}
                  {g.items.length > PER_BAY && (
                    <Link
                      href={`/mahsulotlar?kategoriya=${g.id}`}
                      className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold hover:underline"
                      style={{ color: g.color }}
                    >
                      Yana {g.items.length - PER_BAY} ta brend <ArrowRight className="size-4" />
                    </Link>
                  )}
                </div>
              ))}
        </div>
      </div>
    </section>
  );
}

/** Fragment bozori: username, +888 raqam, sovg‘alar */
export function FragmentStrip() {
  const tiles = [
    { tur: "username", icon: "@", title: "Username’lar", text: "Qisqa va esda qoladigan Telegram username" },
    { tur: "number", icon: "☎", title: "+888 raqamlar", text: "SIM-kartasiz anonim Telegram raqami" },
    { tur: "gift", icon: "🎁", title: "Sovg‘alar (NFT)", text: "Noyob kolleksion Telegram sovg‘alari" },
  ];
  return (
    <section className="keep-light bg-[#040b2e] text-[#fff]">
      <div className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 md:pb-20">
        <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#1a1450] via-[#0b1650] to-[#3a2a06] p-6 ring-1 ring-[#ffd21f40] sm:p-10">
          <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 size-72 rounded-full bg-[#ffd21f]/20 blur-3xl" />
          <span aria-hidden className="pointer-events-none absolute right-8 top-6 hidden animate-[float-y_5s_ease-in-out_infinite] text-8xl drop-shadow-[0_10px_30px_rgba(255,210,31,.45)] md:block">
            💎
          </span>
          <span className="inline-flex rounded-full bg-[#ffd21f26] px-3 py-1 text-xs font-bold text-[#ffd21f]">Fragment bozori · jonli narxlar</span>
          <h2 className="mt-3 max-w-2xl text-[clamp(1.8rem,4.5vw,3rem)] font-black italic leading-none tracking-tight">
            Telegram username, +888 raqam va sovg‘alar
          </h2>
          <p className="mt-3 max-w-xl text-[#d6dcf5]">Narxlar fragment.com’dan jonli olinadi va so‘mda ko‘rsatiladi. Balansdan to‘laysiz — admin o‘tkazib beradi.</p>
          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <Link
                key={t.tur}
                href={`/mahsulotlar?bolim=fragment&tur=${t.tur}`}
                className="group flex items-center gap-4 rounded-2xl bg-[#ffffff0d] p-4 ring-1 ring-[#ffffff1f] backdrop-blur transition hover:-translate-y-0.5 hover:bg-[#ffffff14] hover:ring-[#ffd21f80]"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-[#ffe27a] to-[#ff9f00] text-xl font-black text-[#3a2400] shadow-lg shadow-[#ffb40040]">
                  {t.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <b className="block font-extrabold">{t.title}</b>
                  <small className="text-sm text-[#b9c8f5]">{t.text}</small>
                </span>
                <ArrowRight className="size-5 shrink-0 text-[#ffd21f] transition group-hover:translate-x-1" />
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
    { icon: <CartFilled className="size-6" />, title: "Servisni tanlang", text: "Vitrinadan yoki katalogdan kerakli tarif va muddatni tanlang." },
    { icon: <Wallet className="size-6" />, title: "Balansdan to‘lang", text: "Hisobingizni to‘ldiring — narx so‘mda, yashirin to‘lovlarsiz." },
    { icon: <Send className="size-6" />, title: "Ma’lumotni oling", text: "Servis tez faollashtiriladi, ma’lumotlar sizga yuboriladi." },
  ];
  return (
    <section id="qanday" className="keep-light scroll-mt-20 bg-gradient-to-b from-[#0a1f86] to-[#0a1660] text-[#fff]">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 md:grid-cols-[1.1fr_1fr] md:py-20">
        <div>
          <h2 className="text-[clamp(2rem,5vw,3.2rem)] font-black italic leading-none tracking-tight">Buyurtma berish — 3 qadam</h2>
          <ol className="mt-8 space-y-4">
            {steps.map((s, i) => (
              <li key={s.title} className="flex items-start gap-4">
                <span className="relative grid size-14 shrink-0 place-items-center rounded-2xl bg-[#ffffff14] text-[#22d3ee] ring-1 ring-[#ffffff26]">
                  {s.icon}
                  <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-[#ffd21f] text-xs font-black text-[#1a1400]">{i + 1}</span>
                </span>
                <span>
                  <b className="block text-lg font-extrabold">{s.title}</b>
                  <span className="text-[#c9d4ff]">{s.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="rounded-3xl bg-[#02061c] p-6 shadow-2xl shadow-[#02061c80] ring-1 ring-[#82a5ff33] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#b9c8f5]">Tayyormisiz?</p>
          <p className="mt-2 text-3xl font-black italic leading-tight">Kerakli servisni hoziroq oling</p>
          <p className="mt-3 text-[#b9c8f5]">Savol bo‘lsa, operatorimiz Telegram’da kun-u tun javob beradi.</p>
          <Link href="/mahsulotlar" className="metal mt-6 min-h-13 w-full rounded-xl text-base">
            Mahsulotlarni ko‘rish <ArrowRight className="size-4" />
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
