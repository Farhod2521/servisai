"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import Header from "../components/Header";
import { useAuth } from "../components/auth/AuthProvider";
import { useSupport } from "../components/SupportLink";
import { Close, Search, Send, Wallet } from "../components/icons";
import { api, ApiError, type OrderDetail } from "../lib/api";
import { formatPrice } from "../mahsulotlar/catalog-data";

type Kind = "username" | "number" | "gift";
type Filter = "sale" | "auction";
type Sort = "price_asc" | "price_desc" | "listed" | "ending";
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
  icon: string;
  hint: string;
  placeholder: string;
}[] = [
  {
    id: "username",
    label: "Username’lar",
    icon: "@",
    hint: "Qisqa va chiroyli Telegram username’lar",
    placeholder: "Masalan: crypto, shop, uz",
  },
  {
    id: "number",
    label: "+888 raqamlar",
    icon: "☎",
    hint: "SIM-kartasiz anonim Telegram raqamlari",
    placeholder: "Masalan: 888 0 777",
  },
  {
    id: "gift",
    label: "Sovg‘alar",
    icon: "🎁",
    hint: "Kolleksion Telegram sovg‘alari (NFT)",
    placeholder: "Masalan: Plush Pepe, Durov’s Cap",
  },
];
const SORTS: { id: Sort; label: string }[] = [
  { id: "price_asc", label: "Arzonroq" },
  { id: "price_desc", label: "Qimmatroq" },
  { id: "listed", label: "Yangi qo‘shilgan" },
  { id: "ending", label: "Tugashiga oz qolgan" },
];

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

export default function FragmentMarket() {
  const [kind, setKind] = useState<Kind>("username");
  const [filter, setFilter] = useState<Filter>("sale");
  const [sort, setSort] = useState<Sort>("price_asc");
  const [queryText, setQueryText] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [buying, setBuying] = useState<Item | null>(null);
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

  return (
    <>
      <Header />
      <main className="flex-1 bg-slate-50/60">
        {/* Sarlavha */}
        <section className="keep-light relative overflow-hidden bg-gradient-to-br from-[#0b1437] via-[#132a7a] to-[#1557ff] text-white">
          <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-sky-400/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 left-1/3 size-96 rounded-full bg-indigo-400/20 blur-3xl" />
          <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 md:py-16">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-xs font-semibold ring-1 ring-white/20">
              💎 Fragment bozori · jonli narxlar
            </span>
            <h1 className="mt-4 max-w-3xl text-3xl font-extrabold leading-tight sm:text-5xl">
              Username, +888 raqam va kolleksion sovg‘alar
            </h1>
            <p className="mt-3 max-w-2xl text-blue-100/80">
              Fragment.com dagi sotuvdagi elementlar so‘mda. Balansingizdan
              to‘laysiz — admin Fragment’da sotib olib, sizning hamyoningizga
              o‘tkazadi.
            </p>
            {data && (
              <p className="mt-4 text-sm text-blue-100/70">
                1 TON ≈{" "}
                <b className="text-white">{formatPrice(data.ton_uzs)}</b>
              </p>
            )}
          </div>
        </section>

        <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          {/* Turlar */}
          <div className="grid gap-3 sm:grid-cols-3">
            {KINDS.map((k) => (
              <button
                key={k.id}
                onClick={() => k.id !== kind && change(() => setKind(k.id))}
                className={`flex items-center gap-4 rounded-2xl p-4 text-left transition ${
                  kind === k.id
                    ? "bg-brand text-white shadow-lg shadow-blue-600/25"
                    : "bg-white ring-1 ring-slate-200 hover:ring-brand"
                }`}
              >
                <span
                  className={`grid size-12 shrink-0 place-items-center rounded-xl text-2xl font-extrabold ${kind === k.id ? "bg-white/15" : "bg-brand-soft text-brand"}`}
                >
                  {k.icon}
                </span>
                <span>
                  <span className="block font-bold">{k.label}</span>
                  <span
                    className={`text-xs ${kind === k.id ? "text-white/80" : "text-slate-500"}`}
                  >
                    {k.hint}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {/* Filtrlar */}
          <div className="mt-5 flex flex-col gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-100 md:flex-row md:items-center">
            <label className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={queryText}
                onChange={(e) => {
                  setLoading(true);
                  setQueryText(e.target.value);
                }}
                placeholder={current.placeholder}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100"
              />
            </label>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ["sale", "Sotuvda"],
                  ["auction", "Auksionda"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => id !== filter && change(() => setFilter(id))}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${filter === id ? "bg-white text-brand shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <select
              value={sort}
              onChange={(e) => change(() => setSort(e.target.value as Sort))}
              className="h-11 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold outline-none focus:border-brand"
            >
              {SORTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>

          {filter === "auction" && (
            <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-100">
              ⏳ Auksiondagi elementlar narxi stavkalar bilan o‘zgarib turadi —
              ularni sotib olish uchun admin bilan kelishiladi.
            </p>
          )}

          {error && (
            <p className="mt-6 rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">
              {error}
            </p>
          )}

          {/* Ro‘yxat */}
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {loading && items.length === 0
              ? Array.from({ length: 8 }, (_, i) => (
                  <div
                    key={i}
                    className="h-52 animate-pulse rounded-2xl bg-white ring-1 ring-slate-100"
                  />
                ))
              : items.map((it) => (
                  <Card key={it.slug} item={it} onBuy={() => setBuying(it)} />
                ))}
          </div>
          {!loading && !error && items.length === 0 && (
            <div className="mt-6 rounded-2xl bg-white p-10 text-center text-slate-500 ring-1 ring-slate-100">
              Hech narsa topilmadi — boshqa so‘z bilan qidirib ko‘ring
            </div>
          )}
          {data?.next_offset && items.length > 0 && (
            <div className="mt-8 text-center">
              <button
                onClick={loadMore}
                disabled={more}
                className="rounded-xl bg-white px-6 py-3 text-sm font-semibold text-brand ring-1 ring-slate-200 transition hover:ring-brand disabled:opacity-60"
              >
                {more ? "Yuklanmoqda…" : "Yana ko‘rsatish"}
              </button>
            </div>
          )}

          {/* Qanday ishlaydi */}
          <div className="mt-12 grid gap-4 md:grid-cols-4">
            {[
              [
                "1",
                "Tanlang",
                "Sotuvdagi username, raqam yoki sovg‘ani tanlang",
              ],
              ["2", "To‘lang", "Narx so‘mda — balansingizdan yechiladi"],
              [
                "3",
                "Hamyon",
                "NFT o‘tkaziladigan TON hamyoningizni (Tonkeeper) yozing",
              ],
              [
                "4",
                "Oling",
                "Admin Fragment’da sotib olib, sizga o‘tkazadi (1–24 soat)",
              ],
            ].map(([n, t, d]) => (
              <div
                key={n}
                className="rounded-2xl bg-white p-5 ring-1 ring-slate-100"
              >
                <span className="grid size-9 place-items-center rounded-xl bg-brand-soft font-extrabold text-brand">
                  {n}
                </span>
                <h3 className="mt-3 font-bold">{t}</h3>
                <p className="mt-1 text-sm text-slate-500">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </main>
      {buying && <BuyDialog item={buying} onClose={() => setBuying(null)} />}
    </>
  );
}

function Card({ item, onBuy }: { item: Item; onBuy: () => void }) {
  const support = useSupport();
  const [imgOk, setImgOk] = useState(true);
  const timeLeft = left(item.ends_at);
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl bg-white ring-1 ring-slate-100 transition hover:-translate-y-0.5 hover:shadow-lg hover:ring-brand/30">
      {item.kind === "gift" ? (
        <div className="relative aspect-square bg-gradient-to-br from-slate-100 to-slate-200">
          {item.image && imgOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.image}
              alt={item.name}
              loading="lazy"
              onError={() => setImgOk(false)}
              className="size-full object-cover"
            />
          ) : (
            <span className="grid size-full place-items-center text-6xl">
              🎁
            </span>
          )}
        </div>
      ) : (
        <div className="keep-light grid h-28 place-items-center bg-gradient-to-br from-[#0b1437] to-[#1557ff] px-4">
          <span className="truncate text-2xl font-extrabold tracking-tight text-white">
            {item.kind === "username" && !item.name.startsWith("@")
              ? `@${item.name}`
              : item.name}
          </span>
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 font-bold">
            {item.kind === "gift" ? item.name : item.title}
          </h3>
          {item.status && (
            <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
              {item.status}
            </span>
          )}
        </div>
        {timeLeft && (
          <p className="mt-1 text-xs text-amber-600">⏳ {timeLeft} qoldi</p>
        )}
        <div className="mt-auto pt-3">
          <div className="text-xl font-extrabold text-brand">
            {item.price ? formatPrice(item.price) : "—"}
          </div>
          <div className="text-xs text-slate-500">{tonText(item.ton)}</div>
          <div className="mt-3 flex gap-2">
            {item.buyable ? (
              <button
                onClick={onBuy}
                className="flex-1 rounded-xl bg-brand py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition hover:bg-brand-dark"
              >
                Sotib olish
              </button>
            ) : (
              <a
                href={`https://t.me/${support}`}
                target="_blank"
                rel="noreferrer"
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700"
              >
                <Send className="size-4" /> Admin bilan
              </a>
            )}
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              title="Fragment’da ko‘rish"
              className="grid w-11 place-items-center rounded-xl text-sm ring-1 ring-slate-200 hover:bg-slate-50"
            >
              ↗
            </a>
          </div>
        </div>
      </div>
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
