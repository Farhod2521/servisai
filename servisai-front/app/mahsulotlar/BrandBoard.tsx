"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { ShowGroup, ShowItem } from "../components/home/groups";
import { ArrowRight, Heart } from "../components/icons";
import { type CatalogProduct, discountPercent, durationText, formatPrice, isSoldOut, sellers, stockLabel } from "./catalog-data";
import { tr } from "../lib/i18n";

const PER_BAY = 6;
const ROW = "group grid w-full items-center gap-3 border-b border-h-line py-2 text-left transition hover:bg-h-veil";

function Plus() {
  return (
    <span aria-hidden className="metal size-11 rounded-full text-xl transition group-hover:scale-110">
      <span className="relative z-10">+</span>
    </span>
  );
}

/** Ustun sarlavhasi: ikonka, nom, soni va tagida bo‘lim rangidagi chiziq */
export function BayHead({ icon, title, note, color }: { icon?: ReactNode; title: string; note: string; color: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b-4 pb-2.5" style={{ borderColor: color }}>
      <h2 className="flex min-w-0 items-center gap-2.5 text-xl font-extrabold text-h-ink">
        {icon && <span className="shrink-0 text-h-accent [&_svg]:size-5">{icon}</span>}
        <span className="truncate">{title}</span>
      </h2>
      <span className="shrink-0 text-xs font-semibold text-h-soft">{note}</span>
    </div>
  );
}

/** Bo‘limlar ustunlarda, har birida brendlar va eng arzon narx. Bitta bo‘lim tanlansa — hamma brendi */
export function BrandBoard({
  groups,
  onBrand,
  onCategory,
}: {
  groups: ShowGroup[];
  onBrand: (group: ShowGroup, brand: string) => void;
  onCategory: (group: ShowGroup) => void;
}) {
  const single = groups.length === 1;
  return (
    <div className={`mt-6 ${single ? "" : "gap-x-10 md:columns-2"}`}>
      {groups.map((g) => {
        const items = single ? g.items : g.items.slice(0, PER_BAY);
        return (
          <section key={g.id} className="mb-11 break-inside-avoid" style={{ ["--neon" as string]: g.color }}>
            <BayHead icon={g.icon} title={tr(g.label)} note={tr("{0} ta brend", g.items.length)} color={g.color} />
            <div className={single ? "grid gap-x-10 md:grid-cols-2" : ""}>
              {items.map((it) => (
                <BrandRow key={it.key} item={it} onPick={it.isBrand ? () => onBrand(g, it.key) : undefined} />
              ))}
            </div>
            {items.length < g.items.length && (
              <button onClick={() => onCategory(g)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-h-accent hover:underline">
                {tr("Yana {0} ta brend", g.items.length - items.length)}{" "}<ArrowRight className="size-4" />
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function BrandRow({ item: it, onPick }: { item: ShowItem; onPick?: () => void }) {
  const className = `${ROW} min-h-[68px] grid-cols-[42px_minmax(0,1fr)_auto_44px] ${it.soldOut ? "opacity-50" : ""}`;
  const body = (
    <>
      <span className="size-10 overflow-hidden rounded-xl text-[10px]">{it.logo}</span>
      <span className="min-w-0">
        <b className="block truncate font-extrabold leading-tight text-h-ink">{it.name}</b>
        <small className="text-sm text-h-soft">{it.soldOut ? tr("Hozircha tugagan") : tr("{0} ta tarif", it.count)}</small>
      </span>
      <span className="whitespace-nowrap text-right text-lg font-black italic text-h-gold">{it.price !== null ? tr("{0} dan", formatPrice(it.price)) : "—"}</span>
      <Plus />
    </>
  );
  // Brendi yo‘q yakka mahsulot to‘g‘ridan-to‘g‘ri o‘z sahifasiga ochiladi
  return onPick ? (
    <button onClick={onPick} className={className}>
      {body}
    </button>
  ) : (
    <Link href={it.href} className={className}>
      {body}
    </Link>
  );
}

/** Tarif qatori: brendlar ro‘yxati bilan bir xil ko‘rinishda */
export function ProductRow({ product: p, color, favorite, onFavorite }: { product: CatalogProduct; color: string; favorite: boolean; onFavorite: () => void }) {
  const soldOut = isSoldOut(p);
  const discount = discountPercent(p);
  const meta = [
    sellers.find((s) => s.id === p.seller)?.short,
    durationText(p.durations[0], p.duration_unit),
    soldOut ? tr("Hozircha tugagan") : stockLabel(p),
  ].filter(Boolean);
  const price = (
    <>
      <span className="whitespace-nowrap text-lg font-black italic text-h-gold">{tr("{0} so‘m", formatPrice(p.price))}</span>
      {p.old_price && <span className="whitespace-nowrap text-xs text-h-soft line-through">{formatPrice(p.old_price)}</span>}
    </>
  );
  return (
    <article className={`${ROW} relative min-h-[72px] grid-cols-[42px_minmax(0,1fr)_36px_44px] sm:grid-cols-[42px_minmax(0,1fr)_auto_36px_44px] ${soldOut ? "opacity-50" : ""}`} style={{ ["--neon" as string]: color }}>
      <span className="size-10 overflow-hidden rounded-xl text-[10px]">{p.logo}</span>
      <div className="min-w-0">
        <h3 className="font-extrabold leading-tight text-h-ink">
          {/* Havola butun qatorni qoplaydi */}
          <Link href={`/mahsulotlar/${p.id}`} className="line-clamp-2 after:absolute after:inset-0">
            {p.name}
          </Link>
        </h3>
        <p className="mt-0.5 text-sm text-h-soft">
          {[...new Set(meta)].join(" · ")}
          {!soldOut && discount > 0 && <span className="ml-2 rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-bold text-white">-{discount}%</span>}
        </p>
        <p className="mt-0.5 flex items-baseline gap-2 sm:hidden">{price}</p>
      </div>
      <p className="hidden flex-col items-end sm:flex">{price}</p>
      <button
        aria-label={favorite ? tr("Sevimlilardan olib tashlash") : tr("Sevimlilarga qo‘shish")}
        aria-pressed={favorite}
        onClick={onFavorite}
        className={`relative z-10 grid size-9 place-items-center rounded-full transition hover:text-rose-500 ${favorite ? "text-rose-500" : "text-h-soft"}`}
      >
        <Heart className="size-5" fill={favorite ? "currentColor" : "none"} />
      </button>
      <Plus />
    </article>
  );
}
