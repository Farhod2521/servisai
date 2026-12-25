"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "../components/auth/AuthProvider";
import { useSupport } from "../components/SupportLink";
import { Clock, Close, Heart, Send, Wallet } from "../components/icons";
import { api, ApiError, type OrderDetail } from "../lib/api";
import { formatPrice } from "./catalog-data";
import { tr, trUnit } from "../lib/i18n";

// Fragment bozori (username, +888 raqam, sovg‘alar): Mahsulotlar sahifasidagi alohida bo‘lim.
// Narxlar jonli — fragment.com dan backend orqali olinadi, so‘mda ko‘rsatiladi.

export type FragmentKind = "username" | "number" | "gift";
export type FragmentFilter = "sale" | "auction";
export type FragmentSort = "price_asc" | "price_desc" | "listed" | "ending";
type Kind = FragmentKind;
type Item = {
  slug: string;
  name: string;
  title: string;
  kind: Kind;
  status: string | null;
  ends_at: string | null;
  ton: number | null;
  price: number | null;
  buyable: boolean;
  url: string;
  image: string | null;
};
type ListResult = {
  items: Item[];
  next_offset: string | null;
  ton_uzs: number;
  markup: number;
};
type Prepared = {
  product_id: string;
  title: string;
  price: number;
  ton: number | null;
};

export const FRAGMENT_KINDS: {
  id: Kind;
  label: string;
  icon: string;
  title: string;
  hint: string;
  type: string;
  placeholder: string;
}[] = [
  {
    id: "username",
    label: "Username’lar",
    icon: "@",
    title: "Telegram username’lar",
    hint: "Qisqa va esda qoladigan username — kanal, bot yoki profil uchun",
    type: "Telegram username",
    placeholder: "Username qidirish…",
  },
  {
    id: "number",
    label: "+888 raqamlar",
    icon: "☎",
    title: "Anonim +888 raqamlar",
    hint: "SIM-kartasiz Telegram raqami — akkaunt ochish va kirish uchun",
    type: "Anonim raqam",
    placeholder: "Masalan: 888 0 777",
  },
  {
    id: "gift",
    label: "Sovg‘alar",
    icon: "🎁",
    title: "Kolleksion sovg‘alar",
    hint: "Noyob Telegram sovg‘alari (NFT) — profilda ko‘rsatish yoki sovg‘a qilish uchun",
    type: "Telegram sovg‘a",
    placeholder: "Masalan: Plush Pepe, Durov’s Cap",
  },
];
export const FRAGMENT_SORTS: { id: FragmentSort; label: string }[] = [
  { id: "price_asc", label: "Arzonroq" },
  { id: "price_desc", label: "Qimmatroq" },
  { id: "listed", label: "Yangi qo‘shilgan" },
  { id: "ending", label: "Tugashiga oz qolgan" },
];
const STATUS: Record<string, string> = {
  "for sale": "Sotuvda",
  "on auction": "Auksionda",
  sold: "Sotilgan",
  taken: "Band",
  available: "Bo‘sh",
};

const tonText = (n: number | null) =>
  n === null
    ? "—"
    : `${n.toLocaleString("ru-RU", { maximumFractionDigits: 2 })} TON`;

function left(iso: string | null): string | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const h = Math.floor(ms / 3.6e6);
  return h >= 24
    ? `${trUnit(Math.floor(h / 24), "kun")} ${trUnit(h % 24, "soat")}`
    : `${trUnit(h, "soat")} ${trUnit(Math.floor((ms % 3.6e6) / 6e4), "daq")}`;
}

const shownName = (it: Item) =>
  it.kind === "username" && !it.name.startsWith("@") ? `@${it.name}` : it.name;

type Loaded = {
  key: string;
  data: ListResult | null;
  items: Item[];
  error: string | null;
};

export default function FragmentResults({
  kind,
  filter,
  sort,
  query,
  view,
  favs,
  onlyFavs,
  onFav,
}: {
  kind: Kind;
  filter: FragmentFilter;
  sort: FragmentSort;
  query: string;
  view: "grid" | "compact" | "list";
  favs: Set<string>;
  onlyFavs: boolean;
  onFav: (slug: string) => void;
}) {
  // Qidiruv yozilgach 400ms kutib so‘rov yuboriladi
  const [q, setQ] = useState(query.trim());
  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 400);
    return () => clearTimeout(t);
  }, [query]);

  const key = `${kind}|${filter}|${sort}|${q}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [more, setMore] = useState(false);
  const [buying, setBuying] = useState<Item | null>(null);
  const req = useRef(0);

  const fetchPage = (offset: string | null) => {
    const params = new URLSearchParams({ q, filter, sort });
    if (offset) params.set("offset", offset);
    return api<ListResult>(`/market/${kind}?${params}`);
  };

  useEffect(() => {
    const id = ++req.current;
    const params = new URLSearchParams({ q, filter, sort });
    api<ListResult>(`/market/${kind}?${params}`)
      .then((r) => {
        if (id === req.current)
          setLoaded({ key, data: r, items: r.items, error: null });
      })
      .catch((e: Error) => {
        if (id === req.current)
          setLoaded({ key, data: null, items: [], error: e.message });
      });
  }, [key, kind, filter, sort, q]);

  const loading = loaded?.key !== key;
  const items = loading ? [] : loaded.items;
  const error = loading ? null : loaded.error;
  const data = loading ? null : loaded.data;
  const shown = onlyFavs ? items.filter((it) => favs.has(it.slug)) : items;

  const loadMore = async () => {
    if (!data?.next_offset || !loaded) return;
    setMore(true);
    try {
      const r = await fetchPage(data.next_offset);
      setLoaded((s) =>
        s && s.key === key
          ? {
              ...s,
              data: r,
              items: [
                ...s.items,
                ...r.items.filter(
                  (x) => !s.items.some((y) => y.slug === x.slug),
                ),
              ],
            }
          : s,
      );
    } catch (e) {
      setLoaded((s) => (s ? { ...s, error: (e as Error).message } : s));
    } finally {
      setMore(false);
    }
  };

  const type = tr(FRAGMENT_KINDS.find((k) => k.id === kind)!.type);
  const gridCols =
    kind === "gift"
      ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
      : "grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-3";

  return (
    <>
      {filter === "auction" && (
        <p className="mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 ring-1 ring-amber-100">
          {tr("⏳ Auksiondagi elementlar narxi stavkalar bilan o‘zgarib turadi — ularni sotib olish uchun admin bilan kelishiladi.")}
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-xl bg-rose-50 p-3.5 text-sm text-rose-700">
          {error}
        </p>
      )}

      {view === "list" ? (
        <div className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
          {loading
            ? Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="h-16 animate-pulse bg-white" />
              ))
            : shown.map((it) => (
                <Row
                  key={it.slug}
                  item={it}
                  type={type}
                  fav={favs.has(it.slug)}
                  onFav={() => onFav(it.slug)}
                  onBuy={() => setBuying(it)}
                />
              ))}
        </div>
      ) : (
        <div className={`mt-4 grid gap-3 ${gridCols}`}>
          {loading
            ? Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className={`animate-pulse rounded-2xl bg-white ring-1 ring-slate-100 ${kind === "gift" ? "aspect-[3/4]" : "h-44"}`}
                />
              ))
            : shown.map((it) => (
                <Card
                  key={it.slug}
                  item={it}
                  type={type}
                  fav={favs.has(it.slug)}
                  onFav={() => onFav(it.slug)}
                  onBuy={() => setBuying(it)}
                />
              ))}
        </div>
      )}

      {!loading && !error && shown.length === 0 && (
        <div className="mt-4 rounded-2xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-100">
          {onlyFavs
            ? tr("Sevimlilar ro‘yxati bo‘sh — kartadagi ♡ ni bosing")
            : tr("Hech narsa topilmadi — boshqa so‘z bilan qidirib ko‘ring")}
        </div>
      )}
      {data?.next_offset && items.length > 0 && !onlyFavs && (
        <div className="mt-6 text-center">
          <button
            onClick={loadMore}
            disabled={more}
            className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-amber-700 hover:ring-amber-300 disabled:opacity-60"
          >
            {more ? tr("Yuklanmoqda…") : tr("Yana ko‘rsatish")}
          </button>
        </div>
      )}

      {/* Qanday ishlaydi */}
      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["1", tr("Tanlang"), tr("Sotuvdagi username, raqam yoki sovg‘ani")],
          ["2", tr("To‘lang"), tr("Narx so‘mda — balansingizdan yechiladi")],
          ["3", tr("Hamyon"), tr("TON hamyoningiz manzilini (Tonkeeper) yozing")],
          ["4", tr("Oling"), tr("Admin Fragment’da olib, sizga o‘tkazadi")],
        ].map(([n, t, d]) => (
          <div
            key={n}
            className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-100"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-sm font-extrabold text-amber-700">
              {n}
            </span>
            <div>
              <h3 className="text-sm font-bold">{t}</h3>
              <p className="mt-0.5 text-xs text-slate-500">{d}</p>
            </div>
          </div>
        ))}
      </div>
      {buying && <BuyDialog item={buying} onClose={() => setBuying(null)} />}
    </>
  );
}

type CardProps = {
  item: Item;
  type: string;
  fav: boolean;
  onFav: () => void;
  onBuy: () => void;
};

function StatusPill({ status }: { status: string | null }) {
  if (!status) return null;
  const label = tr(STATUS[status.toLowerCase()] ?? status);
  const tone =
    label === "Sotuvda"
      ? "bg-emerald-50 text-emerald-700"
      : label === "Auksionda"
        ? "bg-amber-50 text-amber-700"
        : "bg-slate-100 text-slate-500";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`}
    >
      {label}
    </span>
  );
}

function FavButton({
  fav,
  onFav,
  className = "",
}: {
  fav: boolean;
  onFav: () => void;
  className?: string;
}) {
  return (
    <button
      onClick={onFav}
      title={fav ? tr("Sevimlilardan olish") : tr("Sevimlilarga qo‘shish")}
      className={`grid size-7 place-items-center rounded-full transition ${
        fav
          ? "bg-rose-50 text-rose-500"
          : "bg-white/80 text-slate-400 hover:text-rose-500"
      } ${className}`}
    >
      <Heart className="size-3.5" fill={fav ? "currentColor" : "none"} />
    </button>
  );
}

function Actions({ item, onBuy }: { item: Item; onBuy: () => void }) {
  const support = useSupport();
  return (
    <div className="flex shrink-0 gap-1.5">
      {item.buyable ? (
        <button
          onClick={onBuy}
          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white shadow-sm shadow-blue-600/20 transition hover:bg-brand-dark"
        >
          {tr("Sotib olish")}
        </button>
      ) : (
        <a
          href={`https://t.me/${support}`}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-700"
        >
          <Send className="size-3.5" /> Admin
        </a>
      )}
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        title={tr("Fragment’da ko‘rish")}
        className="grid size-7 place-items-center rounded-lg text-xs text-slate-500 ring-1 ring-slate-200 hover:bg-amber-50 hover:text-amber-700"
      >
        ↗
      </a>
    </div>
  );
}

function Price({ item }: { item: Item }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-base font-extrabold leading-tight text-slate-900">
        {item.price ? formatPrice(item.price) : "—"}
        {item.price ? (
          <span className="ml-1 text-xs font-semibold text-slate-400">
            {tr("so‘m")}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function GiftImage({ item, className }: { item: Item; className: string }) {
  const [imgOk, setImgOk] = useState(true);
  return item.image && imgOk ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={item.image}
      alt={item.name}
      loading="lazy"
      onError={() => setImgOk(false)}
      className={`object-cover ${className}`}
    />
  ) : (
    <span className={`grid place-items-center text-3xl ${className}`}>🎁</span>
  );
}

function Card({ item, type, fav, onFav, onBuy }: CardProps) {
  const timeLeft = left(item.ends_at);
  return (
    <div className="group flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-amber-500/10 hover:ring-amber-300">
      {item.kind === "gift" ? (
        <div className="relative aspect-square bg-gradient-to-br from-amber-50 to-sky-50">
          <GiftImage item={item} className="size-full" />
          <FavButton
            fav={fav}
            onFav={onFav}
            className="absolute right-2 top-2"
          />
        </div>
      ) : (
        <div className="keep-light relative flex h-20 items-center bg-gradient-to-br from-sky-50 via-white to-amber-50 px-4">
          <span className="truncate pr-8 text-xl font-extrabold tracking-tight text-slate-900">
            {shownName(item)}
          </span>
          <FavButton
            fav={fav}
            onFav={onFav}
            className="absolute right-2 top-2"
          />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-semibold text-slate-500">
            {item.kind === "gift" ? item.name : type}
          </span>
          <StatusPill status={item.status} />
        </div>
        {timeLeft && (
          <p className="flex items-center gap-1 text-[11px] font-semibold text-amber-600">
            <Clock className="size-3.5" />{" "}{tr("{0} qoldi", timeLeft)}
          </p>
        )}
        <div className="mt-auto flex items-end justify-between gap-2 border-t border-slate-100 pt-2.5">
          <Price item={item} />
          <Actions item={item} onBuy={onBuy} />
        </div>
      </div>
    </div>
  );
}

function Row({ item, type, fav, onFav, onBuy }: CardProps) {
  const timeLeft = left(item.ends_at);
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 transition hover:bg-amber-50/40 sm:px-4">
      {item.kind === "gift" ? (
        <GiftImage
          item={item}
          className="size-11 shrink-0 rounded-xl bg-amber-50"
        />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 text-lg font-extrabold text-white">
          {item.kind === "username" ? "@" : "☎"}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-bold text-slate-900">
            {shownName(item)}
          </span>
          <StatusPill status={item.status} />
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span className="truncate">{type}</span>
          <span className="shrink-0 font-bold text-slate-800 sm:hidden">
            {item.price ? tr("{0} so‘m", formatPrice(item.price)) : "—"}
          </span>
          {timeLeft && (
            <span className="flex shrink-0 items-center gap-1 font-semibold text-amber-600">
              <Clock className="size-3" /> {timeLeft}
            </span>
          )}
        </div>
      </div>
      <div className="hidden sm:block">
        <Price item={item} />
      </div>
      <FavButton fav={fav} onFav={onFav} />
      <Actions item={item} onBuy={onBuy} />
    </div>
  );
}

function BuyDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const { user, openLogin, refreshUser } = useAuth();
  const [wallet, setWallet] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; topUp: boolean } | null>(
    null,
  );
  const [order, setOrder] = useState<OrderDetail | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await api<Prepared>("/market/prepare", {
        method: "POST",
        json: { slug: item.slug },
      });
      const o = await api<OrderDetail>("/orders", {
        method: "POST",
        json: {
          product_id: p.product_id,
          quantity: 1,
          customer_input: wallet.trim(),
          comment: `Fragment: ${item.url} · ${tonText(p.ton)}`,
        },
      });
      setOrder(o);
      refreshUser();
    } catch (e) {
      setError({
        text: (e as Error).message,
        topUp: e instanceof ApiError && e.status === 402,
      });
    } finally {
      setBusy(false);
    }
  };

  const buy = () => {
    if (wallet.trim().length < 3)
      return setError({
        text: tr("TON hamyon manzilingizni yoki @username ingizni kiriting"),
        topUp: false,
      });
    if (!user) openLogin({ onSuccess: submit });
    else submit();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-md animate-[pop_.22s_ease-out] rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-2xl">
            💎
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-extrabold">
              {item.kind === "gift" ? item.name : tr(item.title)}
            </h2>
            <p className="text-sm text-slate-500">{tr("Fragment bozoridan")}</p>
          </div>
          <button
            onClick={onClose}
            className="grid size-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100"
            aria-label={tr("Yopish")}
          >
            <Close className="size-5" />
          </button>
        </div>

        {order ? (
          <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-100">
            <p className="font-semibold">
              {tr("✅ Buyurtma {0} qabul qilindi", order.number)}
            </p>
            <p className="mt-1 text-emerald-800/80">
              {tr("Admin Fragment’da sotib olib, ko‘rsatgan hamyoningizga o‘tkazadi (odatda 1–24 soat). Narx o‘zgarib ketgan bo‘lsa, buyurtma bekor qilinib pul hisobingizga qaytadi.")}
            </p>
            <Link
              href="/profil?tab=buyurtmalar"
              className="mt-3 inline-block rounded-lg bg-white px-4 py-2 font-semibold text-emerald-700 ring-1 ring-emerald-200"
            >
              {tr("Buyurtmalarim")}
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-5 flex items-end justify-between rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <span className="text-sm text-slate-500">{tr("To‘lanadi")}</span>
              <span className="text-2xl font-extrabold text-brand">
                {item.price ? formatPrice(item.price) : "—"}
              </span>
            </div>
            <label className="mt-5 block text-sm font-semibold">
              {tr("TON hamyon manzili")}
            </label>
            <input
              autoFocus
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && buy()}
              placeholder={tr("UQ… (Tonkeeper) yoki @username")}
              className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100"
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              {item.kind === "gift"
                ? tr("Sovg‘a NFT sifatida shu hamyonga o‘tkaziladi, so‘ng uni Fragment orqali Telegram profilingizga chiqarasiz.")
                : tr("NFT shu hamyonga o‘tkaziladi. So‘ng fragment.com da hamyoningizni ulab, uni Telegram akkauntingizga biriktirasiz.")}{" "}
              {tr("Hamyon bo‘lmasa — @username yozing, admin siz bilan bog‘lanadi.")}
            </p>
            {error && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {tr(error.text)}{" "}
                {error.topUp && (
                  <Link
                    href="/profil?tab=hisob"
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    <Wallet className="size-4" />{" "}{tr("Hisobni to‘ldirish")}
                  </Link>
                )}
              </p>
            )}
            <button
              onClick={buy}
              disabled={busy}
              className="mt-5 w-full rounded-xl bg-brand py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-brand-dark disabled:opacity-60"
            >
              {busy
                ? tr("Yuborilmoqda…")
                : user
                  ? tr("Balansdan to‘lash")
                  : tr("Kirish va to‘lash")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
