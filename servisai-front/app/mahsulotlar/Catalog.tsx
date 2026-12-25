"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import Header from "../components/Header";
import { CAT_COLORS, groupProducts, type ShowGroup } from "../components/home/groups";
import { Cart, ChevronDown, ChevronRight, Close, Filter, Grid, Heart, ListIcon, Search, Star } from "../components/icons";
import type { ProductCategory } from "../lib/api";
import { useFavs } from "../lib/favs";
import { useProducts } from "../lib/products";
import { BayHead, BrandBoard, ProductRow } from "./BrandBoard";
import { badgeStyles, bannerLogos, brandLogo, catalogCategories, type CatalogProduct, discountPercent, durationText, formatCount, formatPrice, isSoldOut, productTypes, sellers, stockLabel, toCatalogProduct } from "./catalog-data";
import FragmentResults, { FRAGMENT_KINDS, FRAGMENT_SORTS, type FragmentFilter, type FragmentKind, type FragmentSort } from "./FragmentResults";
import { tr } from "../lib/i18n";

const sortOptions = [
  { id: "popular", label: "Ommabop" },
  { id: "cheap", label: "Arzonroq" },
  { id: "expensive", label: "Qimmatroq" },
  { id: "sold", label: "Ko‘p sotilgan" },
  { id: "discount", label: "Chegirma bo‘yicha" },
] as const;
type SortId = (typeof sortOptions)[number]["id"];
type Section = "services" | "fragment";
type View = "grid" | "compact" | "list";
type Unit = "all" | "month" | "day" | "item";

const UNITS: { id: Unit; label: string }[] = [
  { id: "all", label: "Barchasi" },
  { id: "month", label: "Oylik" },
  { id: "day", label: "Kunlik" },
  { id: "item", label: "Bir martalik" },
];
const PRICE_CHIPS: { label: string; min: number | null; max: number | null }[] = [
  { label: "50 minggacha", min: null, max: 50_000 },
  { label: "50–200 ming", min: 50_000, max: 200_000 },
  { label: "200 ming – 1 mln", min: 200_000, max: 1_000_000 },
  { label: "1 mln dan", min: 1_000_000, max: null },
];
const VIEWS: { id: View; label: string; icon: ReactNode }[] = [
  { id: "list", label: "Ro‘yxat", icon: <ListIcon className="size-4" /> },
  { id: "grid", label: "Katta kartalar", icon: <Grid className="size-4" /> },
  {
    id: "compact",
    label: "Ixcham kartalar",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="size-4" aria-hidden="true">
        {[3, 10, 17].flatMap((y) => [3, 10, 17].map((x) => <rect key={`${x}-${y}`} x={x} y={y} width="4.5" height="4.5" rx="1.2" />))}
      </svg>
    ),
  },
];

// Katalogda yuzlab mahsulot bor — kartochkalar bo‘lib-bo‘lib chiqariladi
const PAGE_SIZE = 60;
const BRANDS_SHOWN = 12;

// Yon panel faqat katta ekranda chiziladi: yashirin (display:none) nusxadagi SVG logolar
// (Gemini gradienti) sahifadagi boshqa logolarni buzmasligi uchun
const LG = "(min-width: 1024px)";
function useIsLg() {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(LG);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(LG).matches,
    () => false,
  );
}

const num = (s: string) => {
  const n = Number(s.replace(/\D/g, ""));
  return s.trim() && Number.isFinite(n) ? n : null;
};

export default function Catalog() {
  const params = useSearchParams();
  const { products: apiProducts, error, loading } = useProducts();

  const [section, setSection] = useState<Section>(params.get("bolim") === "fragment" ? "fragment" : "services");
  const [query, setQuery] = useState(params.get("q") ?? "");
  // Bosh sahifadagi havolalar: ?brend=ChatGPT, ?kategoriya=chat
  const initialCat = params.get("kategoriya");
  const [category, setCategory] = useState<ProductCategory | "all">(
    catalogCategories.some((c) => c.id === initialCat) ? (initialCat as ProductCategory) : "all",
  );
  const [brand, setBrand] = useState<string | null>(params.get("brend"));
  const [brandQuery, setBrandQuery] = useState("");
  const [allBrands, setAllBrands] = useState(false);
  const [sort, setSort] = useState<SortId>("popular");
  // Servislar ro‘yxat ko‘rinishida ochiladi, Fragment — kartalarda; har biri o‘z tanlovini eslab turadi
  const [views, setViews] = useState<Record<Section, View>>({ services: "list", fragment: "grid" });
  const view = views[section];
  const setView = (v: View) => setViews((s) => ({ ...s, [section]: v }));
  const [minText, setMinText] = useState("");
  const [maxText, setMaxText] = useState("");
  const [unit, setUnit] = useState<Unit>("all");
  const [onlyStock, setOnlyStock] = useState(false);
  const [onlySale, setOnlySale] = useState(false);
  const [onlyFavs, setOnlyFavs] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const isLg = useIsLg();

  // Fragment bo‘limi
  const initialKind = params.get("tur");
  const [fKind, setFKind] = useState<FragmentKind>(FRAGMENT_KINDS.some((k) => k.id === initialKind) ? (initialKind as FragmentKind) : "username");
  const [fFilter, setFFilter] = useState<FragmentFilter>("sale");
  const [fSort, setFSort] = useState<FragmentSort>("price_asc");

  const productFavs = useFavs("fav:products");
  const fragmentFavs = useFavs("fragment:favs");

  const minPrice = num(minText);
  const maxPrice = num(maxText);

  // Bo‘lim/tur URL’da saqlanadi: havolani ulashsa shu joy ochiladi
  const syncUrl = (s: Section, k: FragmentKind) => {
    const url = s === "fragment" ? `?bolim=fragment&tur=${k}` : location.pathname;
    history.replaceState(null, "", url);
  };
  const switchSection = (s: Section) => {
    setSection(s);
    setOnlyFavs(false);
    syncUrl(s, fKind);
  };
  const switchKind = (k: FragmentKind) => {
    setFKind(k);
    syncUrl("fragment", k);
  };

  // Filtr o‘zgarsa ro‘yxat yana boshidan ko‘rsatiladi
  const filterKey = [query, category, brand, sort, minPrice, maxPrice, unit, onlyStock, onlySale, onlyFavs].join("|");
  const [page, setPage] = useState({ key: filterKey, limit: PAGE_SIZE });
  const limit = page.key === filterKey ? page.limit : PAGE_SIZE;

  // API tartibi (admin bergan sort_order) "Ommabop" saralash sifatida ishlatiladi
  const products = useMemo(() => (apiProducts ?? []).map(toCatalogProduct), [apiProducts]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: products.length };
    for (const p of products) counts[p.category] = (counts[p.category] ?? 0) + 1;
    return counts;
  }, [products]);

  // Ta’minotchi brendlari (tartib — API tartibi, botdagidek): logo, tariflar soni, eng arzon narx
  const brands = useMemo(() => {
    const map = new Map<string, { name: string; logoUrl: string | null; count: number; inStock: number; minPrice: number }>();
    for (const p of products) {
      if (!p.brand || (category !== "all" && p.category !== category)) continue;
      const b = map.get(p.brand) ?? { name: p.brand, logoUrl: p.logo_url, count: 0, inStock: 0, minPrice: Infinity };
      b.count += 1;
      if (!isSoldOut(p)) {
        b.inStock += 1;
        b.minPrice = Math.min(b.minPrice, p.price);
      }
      map.set(p.brand, b);
    }
    return [...map.values()];
  }, [products, category]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = products.filter(
      (p) =>
        (!brand || p.brand === brand) &&
        (category === "all" || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q)) &&
        (minPrice === null || p.price >= minPrice) &&
        (maxPrice === null || p.price <= maxPrice) &&
        (unit === "all" || p.duration_unit === unit) &&
        (!onlyStock || !isSoldOut(p)) &&
        (!onlySale || discountPercent(p) > 0) &&
        (!onlyFavs || productFavs.favs.has(p.id)),
    );
    const sorters: Record<SortId, ((a: CatalogProduct, b: CatalogProduct) => number) | null> = {
      // Bitta brend tanlanganda tariflar arzonidan qimmatiga
      popular: brand ? (a, b) => a.price - b.price : null,
      cheap: (a, b) => a.price - b.price,
      expensive: (a, b) => b.price - a.price,
      sold: (a, b) => b.sold_count - a.sold_count,
      discount: (a, b) => discountPercent(b) - discountPercent(a),
    };
    const sorter = sorters[sort];
    const sorted = sorter ? list.sort(sorter) : list;
    // Tugaganlar har doim oxirida (qolganlarning tartibi saqlanadi)
    return [...sorted.filter((p) => !isSoldOut(p)), ...sorted.filter(isSoldOut)];
  }, [products, query, category, sort, brand, minPrice, maxPrice, unit, onlyStock, onlySale, onlyFavs, productFavs.favs]);

  // Filtr qo‘yilmagan ro‘yxat ko‘rinishi: bo‘limlar va brendlar taxtasi. Filtr/saralash tanlansa — tariflar qatori
  const groups = useMemo(() => groupProducts(apiProducts ?? []), [apiProducts]);
  const boardGroups = category === "all" ? groups : groups.filter((g) => g.id === category);
  const showBoard =
    view === "list" && sort === "popular" && !brand && !query.trim() && minPrice === null && maxPrice === null && unit === "all" && !onlyStock && !onlySale && !onlyFavs && boardGroups.length > 0;
  const openBrand = (g: ShowGroup, name: string) => {
    setCategory(g.id);
    setBrand(name);
    scrollTo({ top: 0 });
  };
  const openCategory = (g: ShowGroup) => {
    setCategory(g.id);
    scrollTo({ top: 0 });
  };

  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setBrand(null);
    setMinText("");
    setMaxText("");
    setUnit("all");
    setOnlyStock(false);
    setOnlySale(false);
    setOnlyFavs(false);
  };

  const activeCategory = catalogCategories.find((c) => c.id === category) ?? catalogCategories[0];
  // Mahsuloti yo‘q kategoriyalar ko‘rsatilmaydi
  const shownCategories = catalogCategories.filter((c) => categoryCounts[c.id]);
  const fragmentKind = FRAGMENT_KINDS.find((k) => k.id === fKind)!;

  // Faol filtrlar: tepada olib tashlanadigan “chip” sifatida ko‘rsatiladi
  const chips: { label: string; clear: () => void }[] =
    section === "services"
      ? [
          ...(query.trim() ? [{ label: `“${query.trim()}”`, clear: () => setQuery("") }] : []),
          ...(category !== "all" ? [{ label: tr(activeCategory.label), clear: () => setCategory("all") }] : []),
          ...(brand ? [{ label: tr(brand), clear: () => setBrand(null) }] : []),
          ...(minPrice !== null ? [{ label: tr("{0} so‘mdan", formatPrice(minPrice)), clear: () => setMinText("") }] : []),
          ...(maxPrice !== null ? [{ label: tr("{0} so‘mgacha", formatPrice(maxPrice)), clear: () => setMaxText("") }] : []),
          ...(unit !== "all" ? [{ label: tr(UNITS.find((u) => u.id === unit)!.label), clear: () => setUnit("all") }] : []),
          ...(onlyStock ? [{ label: tr("Mavjudlari"), clear: () => setOnlyStock(false) }] : []),
          ...(onlySale ? [{ label: tr("Chegirmada"), clear: () => setOnlySale(false) }] : []),
          ...(onlyFavs ? [{ label: tr("Sevimlilar"), clear: () => setOnlyFavs(false) }] : []),
        ]
      : [
          ...(query.trim() ? [{ label: `“${query.trim()}”`, clear: () => setQuery("") }] : []),
          ...(onlyFavs ? [{ label: tr("Sevimlilar"), clear: () => setOnlyFavs(false) }] : []),
        ];

  const filteredBrands = brands.filter((b) => b.name.toLowerCase().includes(brandQuery.trim().toLowerCase()));

  /* ---------- Yon panel (kompyuterda chapda, telefonda tortma oyna) ---------- */
  const filters = (
    <div className="space-y-4">
      {/* Qidiruv */}
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={section === "fragment" ? tr(fragmentKind.placeholder) : tr("Servis, brend yoki tarif…")}
          className="h-11 w-full rounded-xl bg-white pl-9 pr-3 text-sm ring-1 ring-slate-200 outline-none transition focus:ring-2 focus:ring-brand"
        />
      </label>

      {section === "services" ? (
        <>
          <Panel title={tr("Kategoriya")}>
            <div className="space-y-0.5">
              {shownCategories.map((c) => (
                <SideItem
                  key={c.id}
                  active={category === c.id}
                  onClick={() => {
                    setCategory(c.id);
                    setBrand(null);
                  }}
                  icon={c.icon}
                  label={tr(c.label)}
                  count={categoryCounts[c.id] ?? 0}
                />
              ))}
            </div>
          </Panel>

          {brands.length > 0 && (
            <Panel title={tr("Brend")} extra={brand && <button onClick={() => setBrand(null)} className="text-xs font-semibold text-brand hover:underline">{tr("Tozalash")}</button>}>
              {brands.length > 8 && (
                <input
                  value={brandQuery}
                  onChange={(e) => setBrandQuery(e.target.value)}
                  placeholder={tr("Brend qidirish…")}
                  className="mb-2 h-9 w-full rounded-lg bg-slate-50 px-3 text-xs ring-1 ring-slate-200 outline-none focus:ring-brand"
                />
              )}
              <div className="-mr-2 max-h-64 space-y-0.5 overflow-y-auto pr-2 [scrollbar-width:thin]">
                {filteredBrands.map((b) => (
                  <SideItem
                    key={b.name}
                    active={brand === b.name}
                    onClick={() => setBrand(brand === b.name ? null : b.name)}
                    icon={<span className="block size-6 text-[8px]">{brandLogo(b.name, b.logoUrl)}</span>}
                    label={tr(b.name)}
                    count={b.count}
                    dim={b.inStock === 0}
                  />
                ))}
                {filteredBrands.length === 0 && <p className="py-2 text-center text-xs text-slate-400">{tr("Topilmadi")}</p>}
              </div>
            </Panel>
          )}

          <Panel title={tr("Narx (so‘m)")}>
            <div className="flex items-center gap-2">
              <input
                inputMode="numeric"
                value={minText}
                onChange={(e) => setMinText(e.target.value.replace(/[^\d ]/g, ""))}
                placeholder={tr("dan")}
                className="h-9 w-full min-w-0 rounded-lg bg-slate-50 px-3 text-sm ring-1 ring-slate-200 outline-none focus:ring-brand"
              />
              <span className="text-slate-300">—</span>
              <input
                inputMode="numeric"
                value={maxText}
                onChange={(e) => setMaxText(e.target.value.replace(/[^\d ]/g, ""))}
                placeholder={tr("gacha")}
                className="h-9 w-full min-w-0 rounded-lg bg-slate-50 px-3 text-sm ring-1 ring-slate-200 outline-none focus:ring-brand"
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRICE_CHIPS.map((c) => {
                const active = minPrice === c.min && maxPrice === c.max;
                return (
                  <button
                    key={c.label}
                    onClick={() => {
                      setMinText(active || c.min === null ? "" : formatPrice(c.min));
                      setMaxText(active || c.max === null ? "" : formatPrice(c.max));
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      active ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-brand-soft hover:text-brand"
                    }`}
                  >
                    {tr(c.label)}
                  </button>
                );
              })}
            </div>
          </Panel>

          <Panel title={tr("Muddat")}>
            <div className="grid grid-cols-2 gap-1.5">
              {UNITS.map((u) => (
                <button
                  key={u.id}
                  onClick={() => setUnit(u.id)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition ${
                    unit === u.id ? "bg-brand-soft text-brand ring-1 ring-brand/40" : "bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:text-brand"
                  }`}
                >
                  {tr(u.label)}
                </button>
              ))}
            </div>
          </Panel>

          <Panel title={tr("Holat")}>
            <div className="space-y-2">
              <Check checked={onlyStock} onChange={setOnlyStock} label={tr("Faqat mavjudlari")} />
              <Check checked={onlySale} onChange={setOnlySale} label={tr("Chegirmadagilar")} />
              <Check checked={onlyFavs} onChange={setOnlyFavs} label={tr("Sevimlilar ({0})", productFavs.favs.size)} />
            </div>
          </Panel>
        </>
      ) : (
        <>
          <Panel title={tr("Turi")}>
            <div className="space-y-0.5">
              {FRAGMENT_KINDS.map((k) => (
                <SideItem
                  key={k.id}
                  active={fKind === k.id}
                  onClick={() => switchKind(k.id)}
                  icon={<span className="grid size-6 place-items-center rounded-md bg-amber-100 text-xs font-extrabold text-amber-700">{k.icon}</span>}
                  label={tr(k.label)}
                />
              ))}
            </div>
          </Panel>
          <Panel title={tr("Savdo turi")}>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  ["sale", tr("Sotuvda")],
                  ["auction", tr("Auksionda")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setFFilter(id)}
                  className={`rounded-lg py-1.5 text-xs font-bold transition ${fFilter === id ? "bg-amber-400 text-[#451a03] shadow-sm" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Panel>
          <Panel title={tr("Holat")}>
            <Check checked={onlyFavs} onChange={setOnlyFavs} label={tr("Sevimlilar ({0})", fragmentFavs.favs.size)} />
          </Panel>
          <p className="rounded-2xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-100">
            {tr("💎 Narxlar fragment.com’dan jonli olinadi. Balansingizdan to‘laysiz — admin Fragment’da sotib olib, hamyoningizga o‘tkazadi.")}
          </p>
        </>
      )}

      {chips.length > 0 && (
        <button onClick={resetFilters} className="w-full rounded-xl bg-slate-100 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-rose-50 hover:text-rose-600">
          {tr("Filtrlarni tozalash")}
        </button>
      )}
    </div>
  );

  const sortSelect = (
    <div className="relative">
      {section === "services" ? (
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortId)}
          className="h-10 appearance-none rounded-xl bg-white pl-3 pr-9 text-sm font-medium shadow-sm ring-1 ring-slate-200 outline-none focus:ring-brand"
        >
          {sortOptions.map((o) => (
            <option key={o.id} value={o.id}>{tr(o.label)}</option>
          ))}
        </select>
      ) : (
        <select
          value={fSort}
          onChange={(e) => setFSort(e.target.value as FragmentSort)}
          className="h-10 appearance-none rounded-xl bg-white pl-3 pr-9 text-sm font-medium shadow-sm ring-1 ring-slate-200 outline-none focus:ring-amber-400"
        >
          {FRAGMENT_SORTS.map((o) => (
            <option key={o.id} value={o.id}>{tr(o.label)}</option>
          ))}
        </select>
      )}
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2" />
    </div>
  );

  return (
    <>
      <Header search={{ value: query, onChange: setQuery }} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {/* Banner + asosiy bo‘limlar */}
        <section
          className="relative overflow-hidden rounded-3xl bg-[image:var(--h-card)] px-5 py-5 text-h-ink ring-1 ring-h-line sm:px-8 sm:py-6"
        >
          {section === "services" ? (
            <FloatingLogos />
          ) : (
            <span aria-hidden className="pointer-events-none absolute right-10 top-1/2 hidden -translate-y-1/2 select-none text-7xl drop-shadow-[0_8px_20px_rgba(245,158,11,0.35)] lg:block">
              💎
            </span>
          )}
          <div className="relative">
            <nav className="flex items-center gap-1.5 text-xs text-h-soft">
              <Link href="/" className="hover:text-brand">{tr("Bosh sahifa")}</Link>
              <ChevronRight className="size-3" />
              <span>{tr("Mahsulotlar")}</span>
              {section === "fragment" && (
                <>
                  <ChevronRight className="size-3" />
                  <span>Fragment</span>
                </>
              )}
            </nav>
            <h1 className="mt-2 pb-1 text-3xl font-black italic leading-none tracking-tight sm:text-5xl">
              {section === "fragment" ? tr(fragmentKind.title) : tr(brand) ?? (category === "all" ? tr("Barcha servislar") : tr(activeCategory.label))}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-h-ink2 lg:max-w-md">
              {section === "fragment" ? tr(fragmentKind.hint) : tr("Zamonaviy AI va premium servislarni bir joyda. Tez, ishonchli va arzon narxda.")}
            </p>

            <div className="mt-5 inline-flex gap-1 rounded-2xl bg-h-panel p-1 ring-1 ring-h-line backdrop-blur">
              {(
                [
                  ["services", "🛍️", tr("Servislar"), loading ? null : products.length],
                  ["fragment", "💎", tr("Fragment bozori"), null],
                ] as const
              ).map(([id, icon, label, count]) => {
                const active = section === id;
                return (
                  <button
                    key={id}
                    onClick={() => !active && switchSection(id)}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition sm:px-5 ${
                      active
                        ? id === "fragment"
                          ? "bg-gradient-to-br from-amber-300 to-amber-500 text-[#451a03] shadow-md shadow-amber-500/30"
                          : "bg-brand text-white shadow-md shadow-blue-600/25"
                        : "text-h-soft hover:text-h-ink"
                    }`}
                  >
                    <span>{icon}</span>
                    {label}
                    {count !== null && <span className={`text-xs ${active ? "text-white/80" : "text-slate-400"}`}>{count}</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className={`mt-6 ${isLg ? "grid grid-cols-[260px_minmax(0,1fr)] gap-6" : ""}`}>
          {/* Yon panel */}
          {isLg && (
          <aside>
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto rounded-3xl bg-white/70 p-4 ring-1 ring-slate-100 [scrollbar-width:thin]">
              <p className="mb-3 flex items-center gap-2 text-sm font-bold">
                <Filter className="size-4 text-brand" />{" "}{tr("Filtrlar")}
              </p>
              {filters}
            </div>
          </aside>
          )}

          <div className="min-w-0">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <button
                  onClick={() => setDrawer(true)}
                  className="flex h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-semibold shadow-sm ring-1 ring-slate-200 lg:hidden"
                >
                  <Filter className="size-4" />{" "}{tr("Filtrlar")}
                  {chips.length > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand text-[11px] text-white">{chips.length}</span>}
                </button>
                <p className="truncate text-sm font-semibold">
                  {section === "fragment" ? (
                    <span className="flex items-center gap-2">
                      <span className="grid size-6 place-items-center rounded-md bg-amber-100 text-xs font-extrabold text-amber-700">{fragmentKind.icon}</span>
                      {tr(fragmentKind.label)}
                    </span>
                  ) : loading ? (
                    tr("Yuklanmoqda...")
                  ) : (
                    (showBoard ? `${tr("{0} ta brend", boardGroups.reduce((n, g) => n + g.items.length, 0))}, ` : "") + tr("{0} ta tarif", visible.length)
                  )}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {sortSelect}
                <div className="flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
                  {VIEWS.map((v) => (
                    <button
                      key={v.id}
                      aria-label={tr(v.label)}
                      title={tr(v.label)}
                      onClick={() => setView(v.id)}
                      className={`grid size-8 place-items-center rounded-lg transition ${view === v.id ? "bg-brand-soft text-brand" : "text-slate-500 hover:text-brand"}`}
                    >
                      {v.icon}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Faol filtrlar */}
            {chips.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {chips.map((c) => (
                  <button
                    key={c.label}
                    onClick={c.clear}
                    className="flex items-center gap-1 rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    {tr(c.label)} <Close className="size-3" />
                  </button>
                ))}
                <button onClick={resetFilters} className="px-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600">
                  {tr("Hammasini tozalash")}
                </button>
              </div>
            )}

            {section === "fragment" ? (
              <FragmentResults
                kind={fKind}
                filter={fFilter}
                sort={fSort}
                query={query}
                view={view}
                favs={fragmentFavs.favs}
                onlyFavs={onlyFavs}
                onFav={fragmentFavs.toggle}
              />
            ) : (
              <>
                {/* Brendlar: botdagi «Obunani tanlang» tugmalari kabi */}
                {view !== "list" && !brand && !query.trim() && brands.length > 0 && (
                  <section className="mt-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-base font-bold">{tr("Obunani tanlang 👇")}</h2>
                      {brands.length > BRANDS_SHOWN && (
                        <button onClick={() => setAllBrands((v) => !v)} className="text-sm font-semibold text-brand hover:underline">
                          {allBrands ? tr("Kamroq") : tr("Hammasi ({0})", brands.length)}
                        </button>
                      )}
                    </div>
                    <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                      {(allBrands ? brands : brands.slice(0, BRANDS_SHOWN)).map((b) => {
                        const empty = b.inStock === 0;
                        return (
                          <button
                            key={b.name}
                            title={tr("{0}: {1} ta tarif", b.name, b.count)}
                            onClick={() => setBrand(b.name)}
                            className={`flex min-w-0 items-center gap-2.5 rounded-2xl p-2 text-left ring-1 transition ${
                              empty ? "bg-white opacity-60 ring-slate-100 grayscale hover:opacity-100" : "bg-white shadow-sm ring-slate-100 hover:-translate-y-0.5 hover:ring-brand/40"
                            }`}
                          >
                            <span className="size-9 shrink-0 text-xs">{brandLogo(b.name, b.logoUrl)}</span>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-bold">{tr(b.name)}</span>
                              <span className="block truncate text-[11px] text-slate-500">{empty ? tr("Tugagan") : tr("{0} so‘mdan", formatPrice(b.minPrice))}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Mahsulotlar */}
                {loading ? (
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-[380px] animate-pulse rounded-3xl bg-white ring-1 ring-slate-100" />
                    ))}
                  </div>
                ) : error ? (
                  <div className="mt-4 rounded-3xl bg-white px-6 py-16 text-center ring-1 ring-slate-100">
                    <p className="text-lg font-semibold">{tr("Servislarni yuklab bo‘lmadi")}</p>
                    <p className="mt-1 text-sm text-muted">{error}</p>
                    <button onClick={() => location.reload()} className="mt-5 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white">
                      {tr("Qayta urinish")}
                    </button>
                  </div>
                ) : showBoard ? (
                  <BrandBoard groups={boardGroups} onBrand={openBrand} onCategory={openCategory} />
                ) : visible.length > 0 ? (
                  <>
                    {brand && (
                      <button
                        onClick={() => {
                          setBrand(null);
                          setCategory("all");
                        }}
                        className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-h-accent hover:underline"
                      >
                        <ChevronRight className="size-4 rotate-180" />{" "}{tr("Barcha brendlar")}
                      </button>
                    )}
                    {view === "list" && (
                      <div className="mt-4">
                        <BayHead
                          icon={brand ? undefined : activeCategory.icon}
                          title={tr(brand) ?? (category === "all" ? tr("Barcha tariflar") : tr(activeCategory.label))}
                          note={tr("{0} ta tarif", visible.length)}
                          color={CAT_COLORS[brand ? visible[0].category : category] ?? "#22d3ee"}
                        />
                      </div>
                    )}
                    <div
                      className={
                        view === "grid"
                          ? "mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                          : view === "compact"
                            ? "mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
                            : ""
                      }
                    >
                      {visible.slice(0, limit).map((p) => view === "list" ? (
                        <ProductRow
                          key={p.id}
                          product={p}
                          color={CAT_COLORS[p.category] ?? "#22d3ee"}
                          favorite={productFavs.favs.has(p.id)}
                          onFavorite={() => productFavs.toggle(p.id)}
                        />
                      ) : (
                        <ProductCard
                          key={p.id}
                          product={p}
                          view={view}
                          favorite={productFavs.favs.has(p.id)}
                          onFavorite={() => productFavs.toggle(p.id)}
                        />
                      ))}
                    </div>
                    {visible.length > limit && (
                      <button
                        onClick={() => setPage({ key: filterKey, limit: limit + PAGE_SIZE })}
                        className="mx-auto mt-6 block rounded-xl bg-white px-6 py-3 text-sm font-semibold text-brand ring-1 ring-slate-200 hover:ring-brand"
                      >
                        {tr("Yana ko‘rsatish ({0})", visible.length - limit)}
                      </button>
                    )}
                  </>
                ) : (
                  <div className="mt-4 rounded-3xl bg-white px-6 py-16 text-center ring-1 ring-slate-100">
                    <p className="text-lg font-semibold">{tr("Hech narsa topilmadi")}</p>
                    <p className="mt-1 text-sm text-muted">{tr("Filtrlarni o‘zgartirib yoki boshqa so‘z bilan qidirib ko‘ring.")}</p>
                    <button onClick={resetFilters} className="mt-5 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white">
                      {tr("Filtrlarni tozalash")}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      {/* Telefonda filtrlar — chapdan chiqadigan oyna */}
      {drawer && !isLg && (
        <div className="fixed inset-0 z-[70]">
          <button aria-label={tr("Yopish")} onClick={() => setDrawer(false)} className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" />
          <div className="absolute inset-y-0 left-0 flex w-[min(340px,88vw)] flex-col bg-slate-50 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
              <p className="flex items-center gap-2 font-bold">
                <Filter className="size-4 text-brand" />{" "}{tr("Filtrlar")}
              </p>
              <button onClick={() => setDrawer(false)} aria-label={tr("Yopish")} className="grid size-9 place-items-center rounded-xl hover:bg-slate-100">
                <Close className="size-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">{filters}</div>
            <div className="border-t border-slate-200 bg-white p-3">
              <button onClick={() => setDrawer(false)} className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white">
                {section === "services" ? tr("{0} ta mahsulotni ko‘rsatish", visible.length) : tr("Ko‘rsatish")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Yon panel bo‘laklari ---------- */

function Panel({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-100">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{title}</p>
        {extra}
      </div>
      {children}
    </div>
  );
}

function SideItem({ active, onClick, icon, label, count, dim }: { active: boolean; onClick: () => void; icon?: ReactNode; label: string; count?: number; dim?: boolean }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-sm transition ${
        active ? "bg-brand-soft font-semibold text-brand" : `text-slate-700 hover:bg-slate-50 ${dim ? "opacity-50" : ""}`
      }`}
    >
      {icon && <span className="grid shrink-0 place-items-center">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className={`text-xs ${active ? "text-brand" : "text-slate-400"}`}>{count}</span>}
    </button>
  );
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-2 text-left text-sm text-slate-700"
    >
      {label}
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? "bg-brand" : "bg-slate-200"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/* ---------- Kichik komponentlar ---------- */

function ProductCard({
  product: p,
  view,
  favorite,
  onFavorite,
}: {
  product: CatalogProduct;
  view: View;
  favorite: boolean;
  onFavorite: () => void;
}) {
  const discount = discountPercent(p);
  const badge = p.badge && badgeStyles[p.badge];
  const durationLabel = durationText(p.durations[0], p.duration_unit);
  const sellerLabel = sellers.find((s) => s.id === p.seller)?.short;
  const typeLabel = productTypes.find((t) => t.id === p.type)?.short;
  const soldOut = isSoldOut(p);
  const stock = stockLabel(p);

  const heart = (
    <button
      aria-label={favorite ? tr("Sevimlilardan olib tashlash") : tr("Sevimlilarga qo‘shish")}
      aria-pressed={favorite}
      onClick={onFavorite}
      className={`grid size-8 place-items-center rounded-full transition hover:bg-rose-50 ${favorite ? "text-rose-500" : "text-slate-500"}`}
    >
      <Heart className="size-5" fill={favorite ? "currentColor" : "none"} />
    </button>
  );

  const badges = (
    <div className="flex flex-col items-end gap-1.5">
      {badge && <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}>{tr(badge.label)}</span>}
      {soldOut ? (
        <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">{tr("Tugagan")}</span>
      ) : (
        discount > 0 && <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white">-{discount}%</span>
      )}
    </div>
  );

  const chips = (
    <div className="flex flex-wrap gap-1.5">
      {[...new Set([sellerLabel, typeLabel, durationLabel].filter(Boolean))].map((c) => (
        <span key={c} className="rounded-md bg-slate-50 px-2 py-1 text-[11px] text-slate-500 ring-1 ring-slate-100">{c}</span>
      ))}
    </div>
  );

  const price = (
    <div>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl font-black italic text-h-gold">{tr("{0} so‘m", formatPrice(p.price))}</span>
        {p.old_price && <span className="text-xs text-slate-400 line-through">{tr("{0} so‘m", formatPrice(p.old_price))}</span>}
      </p>
      <p className="text-xs text-slate-400">/ {durationText(p.durations[0], p.duration_unit)}</p>
      {stock && (
        <p
          className={`mt-1 text-xs font-semibold ${
            soldOut ? "text-slate-500" : p.stock !== null && p.stock <= 3 ? "text-amber-600" : "text-emerald-600"
          }`}
        >
          {stock}
        </p>
      )}
    </div>
  );

  // "⭐ 4.9 (23)": qavs ichida sotib olganlar soni; reytingi yo‘q servisda faqat sotuvlar
  const stats = (p.rating !== undefined || p.sold_count > 0) && (
    <div className="flex items-center gap-1 text-xs text-slate-500" title={tr("{0} ta sotib olingan", p.sold_count)}>
      {p.rating !== undefined ? (
        <>
          <Star className="size-4 text-amber-400" /> {p.rating.toFixed(1)} ({formatCount(p.sold_count)})
        </>
      ) : (
        <span>{tr("{0} ta sotib olingan", formatCount(p.sold_count))}</span>
      )}
    </div>
  );

  const href = `/mahsulotlar/${p.id}`;

  const buy = soldOut ? (
    <span
      aria-disabled="true"
      className="flex w-full cursor-not-allowed items-center justify-center rounded-xl bg-slate-800 py-3 text-sm font-semibold text-white/90"
    >
      {tr("Hozircha tugagan")}
    </span>
  ) : (
    <Link
      href={href}
      className="metal w-full rounded-xl py-3 text-sm"
      style={{ ["--neon" as string]: CAT_COLORS[p.category] }}
    >
      <Cart className="size-4.5" />{" "}{tr("Sotib olish")}
    </Link>
  );
  const cardTone = soldOut
    ? "bg-slate-50 ring-slate-200 grayscale"
    : "bg-white shadow-sm ring-slate-100 hover:shadow-lg hover:shadow-blue-900/5";

  if (view === "compact") {
    return (
      <article className={`flex flex-col rounded-2xl p-3 ring-1 transition ${cardTone} ${soldOut ? "" : "hover:-translate-y-0.5"}`}>
        <div className="flex items-start justify-between gap-2">
          <Link href={href} className="size-12 shrink-0 text-[10px]">{p.logo}</Link>
          <div className="flex flex-col items-end gap-1">
            {heart}
            {soldOut ? (
              <span className="rounded-full bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white">{tr("Tugagan")}</span>
            ) : (
              discount > 0 && <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">-{discount}%</span>
            )}
          </div>
        </div>
        <h3 className="mt-2 line-clamp-2 min-h-10 text-sm font-bold leading-5">
          <Link href={href} className="hover:text-brand">{p.name}</Link>
        </h3>
        <p className="mt-1 text-[11px] text-slate-400">{durationLabel}</p>
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <span className="text-sm font-black italic text-h-gold">{formatPrice(p.price)} <span className="text-[11px] font-semibold text-slate-400">{tr("so‘m")}</span></span>
          {!soldOut && (
            <Link href={href} aria-label={tr("Sotib olish")} className="metal size-9 shrink-0 rounded-full" style={{ ["--neon" as string]: CAT_COLORS[p.category] }}>
              <Cart className="size-4" />
            </Link>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className={`flex flex-col rounded-3xl p-4 ring-1 transition ${cardTone} ${soldOut ? "" : "hover:-translate-y-0.5"}`}>
      <div className="flex items-start justify-between gap-2">
        <Link href={href} className="size-[72px] shrink-0">{p.logo}</Link>
        <div className="flex items-start gap-1">
          {badges}
          {heart}
        </div>
      </div>
      <h3 className="mt-4 font-bold"><Link href={href} className="hover:text-brand">{p.name}</Link></h3>
      <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-500">{p.description}</p>
      <div className="mt-3">{chips}</div>
      <div className="mt-4 flex-1">{price}</div>
      {stats && <div className="mt-3">{stats}</div>}
      <div className="mt-3">{buy}</div>
    </article>
  );
}

const floatPositions = [
  "right-[30%] top-8 size-20 -rotate-6",
  "right-[16%] top-4 size-20 rotate-3",
  "right-6 top-10 size-20 rotate-6",
];

function FloatingLogos() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden lg:block">
      <div className="absolute -right-10 -top-16 size-80 rounded-full bg-violet-300/30 blur-3xl" />
      <div className="absolute right-1/4 -top-10 size-60 rounded-full bg-sky-300/30 blur-3xl" />
      {bannerLogos.map((logo, i) => (
        <div key={i} className={`absolute drop-shadow-xl ${floatPositions[i]}`}>
          {logo}
        </div>
      ))}
    </div>
  );
}
