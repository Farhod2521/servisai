"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Header from "../components/Header";
import { useAuth } from "../components/auth/AuthProvider";
import { useSupport } from "../components/SupportLink";
import {
  Clock,
  Close,
  Grid,
  Heart,
  ListIcon,
  Search,
  Send,
  Wallet,
} from "../components/icons";
import { api, ApiError, type OrderDetail } from "../lib/api";
import { formatPrice } from "../mahsulotlar/catalog-data";

type Kind = "username" | "number" | "gift";
type Filter = "sale" | "auction";
type Sort = "price_asc" | "price_desc" | "listed" | "ending";
type View = "grid" | "list";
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

const KINDS: {
  id: Kind;
  label: string;
  short: string;
  icon: string;
  title: string;
  hint: string;
  type: string;
  placeholder: string;
}[] = [
  {
    id: "username",
    label: "Username’lar",
    short: "Username",
    icon: "@",
    title: "Telegram username’lar",
    hint: "Qisqa va esda qoladigan username — kanal, bot yoki shaxsiy profil uchun",
    type: "Telegram username",
    placeholder: "Username qidirish…",
  },
  {
    id: "number",
    label: "+888 raqamlar",
    short: "+888",
    icon: "☎",
    title: "Anonim +888 raqamlar",
    hint: "SIM-kartasiz Telegram raqami — akkaunt ochish va kirish uchun",
    type: "Anonim raqam",
    placeholder: "Masalan: 888 0 777",
  },
  {
    id: "gift",
    label: "Sovg‘alar",
    short: "Sovg‘a",
    icon: "🎁",
    title: "Kolleksion sovg‘alar",
    hint: "Noyob Telegram sovg‘alari (NFT) — profilda ko‘rsatish yoki sovg‘a qilish uchun",
    type: "Telegram sovg‘a",
    placeholder: "Masalan: Plush Pepe, Durov’s Cap",
  },
];
const SORTS: { id: Sort; label: string }[] = [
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
    ? `${Math.floor(h / 24)} kun ${h % 24} soat`
    : `${h} soat ${Math.floor((ms % 3.6e6) / 6e4)} daq`;
}

const shownName = (it: Item) =>
  it.kind === "username" && !it.name.startsWith("@") ? `@${it.name}` : it.name;

/* ---------- Sevimlilar (brauzerda saqlanadi) ---------- */
const FAV_KEY = "fragment:favs";
const favListeners = new Set<() => void>();
let favCache: string | null = null;
let favSet: Set<string> = new Set();

function favSnapshot(): Set<string> {
  const raw = localStorage.getItem(FAV_KEY) ?? "[]";
  if (raw !== favCache) {
    favCache = raw;
    try {
      favSet = new Set(JSON.parse(raw) as string[]);
    } catch {
      favSet = new Set();
    }
  }
  return favSet;
}
const EMPTY_FAVS: Set<string> = new Set();

function useFavs() {
  const favs = useSyncExternalStore(
    (cb) => {
      favListeners.add(cb);
      window.addEventListener("storage", cb);
      return () => {
        favListeners.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    favSnapshot,
    () => EMPTY_FAVS,
  );
  const toggle = (slug: string) => {
    const next = new Set(favSnapshot());
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    localStorage.setItem(FAV_KEY, JSON.stringify([...next]));
    favListeners.forEach((f) => f());
  };
  return { favs, toggle };
}

export default function FragmentMarket() {
  const [kind, setKind] = useState<Kind>("username");
  const [filter, setFilter] = useState<Filter>("sale");
  const [sort, setSort] = useState<Sort>("price_asc");
  const [view, setView] = useState<View>("grid");
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [buying, setBuying] = useState<Item | null>(null);
  const { favs, toggle } = useFavs();
  const req = useRef(0);

  // Qidiruv yozilgach 400ms kutib so‘rov yuboriladi
  useEffect(() => {
    const t = setTimeout(() => setQuery(queryText.trim()), 400);
    return () => clearTimeout(t);
  }, [queryText]);

  const fetchPage = useCallback(
    (offset: string | null) => {
      const id = ++req.current;
      const params = new URLSearchParams({ q: query, filter, sort });
      if (offset) params.set("offset", offset);
      return api<ListResult>(`/market/${kind}?${params}`).then((r) => {
        if (id !== req.current) return null;
        return r;
      });
    },
    [kind, filter, sort, query],
  );

  useEffect(() => {
    let alive = true;
    fetchPage(null)
      .then((r) => {
        if (!alive || !r) return;
        setData(r);
        setItems(r.items);
        setError(null);
      })
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchPage]);

  const change = (fn: () => void) => {
    setLoading(true);
    setItems([]);
    fn();
  };

  const loadMore = async () => {
    if (!data?.next_offset) return;
    setMore(true);
    try {
      const r = await fetchPage(data.next_offset);
      if (r) {
        setData(r);
        setItems((list) => [
          ...list,
          ...r.items.filter((x) => !list.some((y) => y.slug === x.slug)),
        ]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMore(false);
    }
  };

  const current = KINDS.find((k) => k.id === kind)!;
  const shown = onlyFavs ? items.filter((it) => favs.has(it.slug)) : items;
  const gridCols =
    kind === "gift"
      ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
      : "grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

  return (
    <>
      <Header />
      <main className="flex-1 bg-slate-50/60">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          {/* Banner */}
          <section className="keep-light relative overflow-hidden rounded-3xl bg-gradient-to-br from-sky-50 via-white to-amber-50 p-5 ring-1 ring-amber-100 sm:p-6">
            <div className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full bg-amber-200/40 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-20 right-40 size-48 rounded-full bg-sky-200/50 blur-3xl" />
            <span className="pointer-events-none absolute right-6 top-1/2 hidden -translate-y-1/2 select-none text-7xl opacity-80 drop-shadow-[0_8px_20px_rgba(245,158,11,0.35)] sm:block">
              💎
            </span>
            <div className="relative flex items-center gap-4 sm:pr-28">
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 text-2xl font-extrabold text-white shadow-lg shadow-amber-500/30">
                {current.icon}
              </span>
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                  💎 Fragment bozori · jonli narxlar
                </span>
                <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                  {current.title}
                </h1>
                <p className="mt-0.5 text-sm text-slate-500">{current.hint}</p>
              </div>
            </div>
            {data && (
              <div className="relative mt-4 flex flex-wrap gap-2 text-xs font-semibold">
                <span className="rounded-full bg-white px-3 py-1 text-slate-600 ring-1 ring-slate-200">
                  1 TON ≈{" "}
                  <b className="text-amber-600">{formatPrice(data.ton_uzs)}</b>
                </span>
                <span className="rounded-full bg-white px-3 py-1 text-slate-600 ring-1 ring-slate-200">
                  Balansdan to‘lov · admin o‘tkazib beradi
                </span>
              </div>
            )}
          </section>

          {/* Turlar + filtrlar */}
          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white p-1 ring-1 ring-slate-200 sm:flex">
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  onClick={() => k.id !== kind && change(() => setKind(k.id))}
                  className={`flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm sm:px-3.5 font-semibold transition ${
                    kind === k.id
                      ? "bg-brand text-white shadow-md shadow-blue-600/20"
                      : "text-slate-600 hover:bg-amber-50 hover:text-amber-700"
                  }`}
                >
                  <span className="text-base leading-none">{k.icon}</span>
                  <span className="sm:hidden">{k.short}</span>
                  <span className="hidden sm:inline">{k.label}</span>
                </button>
              ))}
            </div>

            <label className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={queryText}
                onChange={(e) => {
                  setLoading(true);
                  setQueryText(e.target.value);
                }}
                placeholder={current.placeholder}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-amber-400 focus:ring-4 focus:ring-amber-100"
              />
            </label>

            <div className="flex items-center gap-2">
              <div className="flex gap-0.5 rounded-xl bg-white p-1 ring-1 ring-slate-200">
                {(
                  [
                    ["sale", "Sotuvda"],
                    ["auction", "Auksionda"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    onClick={() => id !== filter && change(() => setFilter(id))}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      filter === id
                        ? "bg-amber-400 text-amber-950 shadow-sm"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                value={sort}
                onChange={(e) => change(() => setSort(e.target.value as Sort))}
                className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs lg:flex-none font-semibold outline-none focus:border-amber-400"
              >
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button
                onClick={() => setOnlyFavs((v) => !v)}
                title="Sevimlilar"
                className={`grid size-10 place-items-center rounded-xl ring-1 transition ${
                  onlyFavs
                    ? "bg-rose-50 text-rose-500 ring-rose-200"
                    : "bg-white text-slate-400 ring-slate-200 hover:text-rose-500"
                }`}
              >
                <Heart
                  className="size-4"
                  fill={onlyFavs ? "currentColor" : "none"}
                />
              </button>
              <div className="hidden gap-0.5 rounded-xl bg-white p-1 ring-1 ring-slate-200 sm:flex">
                {(
                  [
                    ["grid", Grid, "Panjara"],
                    ["list", ListIcon, "Ro‘yxat"],
                  ] as const
                ).map(([id, Icon, label]) => (
                  <button
                    key={id}
                    onClick={() => setView(id)}
                    title={label}
                    className={`grid size-8 place-items-center rounded-lg transition ${
                      view === id
                        ? "bg-brand-soft text-brand"
                        : "text-slate-400 hover:text-slate-700"
                    }`}
                  >
                    <Icon className="size-4" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filter === "auction" && (
            <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 ring-1 ring-amber-100">
              ⏳ Auksiondagi elementlar narxi stavkalar bilan o‘zgarib turadi —
              ularni sotib olish uchun admin bilan kelishiladi.
            </p>
          )}

          {error && (
            <p className="mt-4 rounded-xl bg-rose-50 p-3.5 text-sm text-rose-700">
              {error}
            </p>
          )}

          {/* Ro‘yxat */}
          {view === "grid" ? (
            <div className={`mt-4 grid gap-3 ${gridCols}`}>
              {loading && items.length === 0
                ? Array.from({ length: 8 }, (_, i) => (
                    <div
                      key={i}
                      className={`animate-pulse rounded-2xl bg-white ring-1 ring-slate-100 ${kind === "gift" ? "aspect-[3/4]" : "h-44"}`}
                    />
                  ))
                : shown.map((it) => (
                    <Card
                      key={it.slug}
                      item={it}
                      type={current.type}
                      fav={favs.has(it.slug)}
                      onFav={() => toggle(it.slug)}
                      onBuy={() => setBuying(it)}
                    />
                  ))}
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              {loading && items.length === 0
                ? Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="h-16 animate-pulse bg-white" />
                  ))
                : shown.map((it) => (
                    <Row
                      key={it.slug}
                      item={it}
                      type={current.type}
                      fav={favs.has(it.slug)}
                      onFav={() => toggle(it.slug)}
                      onBuy={() => setBuying(it)}
                    />
                  ))}
            </div>
          )}

          {!loading && !error && shown.length === 0 && (
            <div className="mt-4 rounded-2xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-100">
              {onlyFavs
                ? "Sevimlilar ro‘yxati bo‘sh — kartadagi ♡ ni bosing"
                : "Hech narsa topilmadi — boshqa so‘z bilan qidirib ko‘ring"}
            </div>
          )}
          {data?.next_offset && items.length > 0 && !onlyFavs && (
            <div className="mt-6 text-center">
              <button
                onClick={loadMore}
                disabled={more}
                className="rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:text-amber-700 hover:ring-amber-300 disabled:opacity-60"
              >
                {more ? "Yuklanmoqda…" : "Yana ko‘rsatish"}
              </button>
            </div>
          )}

          {/* Qanday ishlaydi */}
          <div className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["1", "Tanlang", "Sotuvdagi username, raqam yoki sovg‘ani"],
              ["2", "To‘lang", "Narx so‘mda — balansingizdan yechiladi"],
              ["3", "Hamyon", "TON hamyoningiz manzilini (Tonkeeper) yozing"],
              ["4", "Oling", "Admin Fragment’da olib, sizga o‘tkazadi"],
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
        </div>
      </main>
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
  const label = STATUS[status.toLowerCase()] ?? status;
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
      title={fav ? "Sevimlilardan olish" : "Sevimlilarga qo‘shish"}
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
          Sotib olish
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
        title="Fragment’da ko‘rish"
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
            so‘m
          </span>
        ) : null}
      </div>
      <span className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
        💎 {tonText(item.ton)}
      </span>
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
            <Clock className="size-3.5" /> {timeLeft} qoldi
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
            {item.price ? `${formatPrice(item.price)} so‘m` : "—"}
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
        text: "TON hamyon manzilingizni yoki @username ingizni kiriting",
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
              {item.kind === "gift" ? item.name : item.title}
            </h2>
            <p className="text-sm text-slate-500">
              Fragment bozoridan · {tonText(item.ton)}
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid size-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100"
            aria-label="Yopish"
          >
            <Close className="size-5" />
          </button>
        </div>

        {order ? (
          <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-100">
            <p className="font-semibold">
              ✅ Buyurtma {order.number} qabul qilindi
            </p>
            <p className="mt-1 text-emerald-800/80">
              Admin Fragment’da sotib olib, ko‘rsatgan hamyoningizga o‘tkazadi
              (odatda 1–24 soat). Narx o‘zgarib ketgan bo‘lsa, buyurtma bekor
              qilinib pul hisobingizga qaytadi.
            </p>
            <Link
              href="/profil?tab=buyurtmalar"
              className="mt-3 inline-block rounded-lg bg-white px-4 py-2 font-semibold text-emerald-700 ring-1 ring-emerald-200"
            >
              Buyurtmalarim
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-5 flex items-end justify-between rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <span className="text-sm text-slate-500">To‘lanadi</span>
              <span className="text-2xl font-extrabold text-brand">
                {item.price ? formatPrice(item.price) : "—"}
              </span>
            </div>
            <label className="mt-5 block text-sm font-semibold">
              TON hamyon manzili
            </label>
            <input
              autoFocus
              value={wallet}
              onChange={(e) => setWallet(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && buy()}
              placeholder="UQ… (Tonkeeper) yoki @username"
              className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100"
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              {item.kind === "gift"
                ? "Sovg‘a NFT sifatida shu hamyonga o‘tkaziladi, so‘ng uni Fragment orqali Telegram profilingizga chiqarasiz."
                : "NFT shu hamyonga o‘tkaziladi. So‘ng fragment.com da hamyoningizni ulab, uni Telegram akkauntingizga biriktirasiz."}{" "}
              Hamyon bo‘lmasa — @username yozing, admin siz bilan bog‘lanadi.
            </p>
            {error && (
              <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {error.text}{" "}
                {error.topUp && (
                  <Link
                    href="/profil?tab=hisob"
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    <Wallet className="size-4" /> Hisobni to‘ldirish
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
                ? "Yuborilmoqda…"
                : user
                  ? "Balansdan to‘lash"
                  : "Kirish va to‘lash"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
