"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useDialog } from "../components/Dialogs";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Close,
  Eye,
  EyeOff,
  Filter,
  Pencil,
  Plus,
  Search,
  Send,
  Trash,
} from "../components/icons";
import { api, type AdminProduct } from "../lib/api";
import { invalidateProducts } from "../lib/products";
import {
  badgeStyles,
  catalogCategories,
  formatPrice,
  toCatalogProduct,
} from "../mahsulotlar/catalog-data";
import { ErrorText } from "../profil/ui";
import ChannelDialog, { type ChannelState } from "./ChannelDialog";
import DeliveryItemsDialog from "./DeliveryItemsDialog";
import ProductForm from "./ProductForm";

/* ---------- Sozlamalar ---------- */

type Source = AdminProduct["source"];
const SOURCES: { id: Source | "all"; label: string; dot: string }[] = [
  { id: "all", label: "Barchasi", dot: "bg-slate-400" },
  { id: "own", label: "Qo‘lda", dot: "bg-slate-500" },
  { id: "canboso", label: "Canboso", dot: "bg-blue-500" },
  { id: "moonum", label: "Moonum", dot: "bg-violet-500" },
  { id: "fragment", label: "Fragment", dot: "bg-sky-400" },
];
const SOURCE_PILL: Record<Source, string> = {
  own: "bg-slate-100 text-slate-600",
  canboso: "bg-blue-50 text-blue-700",
  moonum: "bg-violet-50 text-violet-700",
  fragment: "bg-sky-50 text-sky-700",
};

type Visibility = "all" | "on" | "off";
type StockFilter = "all" | "in" | "low" | "out";
type SortKey = "sort_order" | "name" | "price" | "profit" | "sold" | "stock";
type Sort = { key: SortKey; dir: 1 | -1 };
const PAGE_SIZES = [25, 50, 100];

const profitOf = (p: AdminProduct) =>
  p.supplier_price != null ? p.price - p.supplier_price : null;
const signed = (n: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatPrice(Math.abs(n))}`;

const SORTERS: Record<SortKey, (a: AdminProduct, b: AdminProduct) => number> = {
  sort_order: (a, b) =>
    a.sort_order - b.sort_order || a.name.localeCompare(b.name),
  name: (a, b) => a.name.localeCompare(b.name),
  price: (a, b) => a.price - b.price,
  profit: (a, b) => (profitOf(a) ?? -Infinity) - (profitOf(b) ?? -Infinity),
  sold: (a, b) => a.sold_count - b.sold_count,
  stock: (a, b) => (a.stock ?? Infinity) - (b.stock ?? Infinity),
};

/* ---------- Asosiy komponent ---------- */

export default function ProductsAdmin({
  startWithNew,
  onNewHandled,
}: {
  startWithNew: boolean;
  onNewHandled: () => void;
}) {
  const { confirm, toast } = useDialog();
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null — forma yopiq, "new" — yangi mahsulot, aks holda tahrirlanayotgan mahsulot
  const [editing, setEditing] = useState<AdminProduct | "new" | null>(
    startWithNew ? "new" : null,
  );
  // Havolalar oynasi ochilgan mahsulot id’si
  const [itemsFor, setItemsFor] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filtrlar
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<Source | "all">("all");
  const [category, setCategory] = useState("all");
  const [visibility, setVisibility] = useState<Visibility>("all");
  const [stock, setStock] = useState<StockFilter>("all");
  const [sort, setSort] = useState<Sort>({ key: "sort_order", dir: 1 });
  const [pageSize, setPageSize] = useState(25);
  // Sahifa raqami filtrlarga bog‘langan: filtr o‘zgarsa avtomatik 1-sahifa
  const [paging, setPaging] = useState({ key: "", page: 0 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPrice, setBulkPrice] = useState(false);
  const [bulkBusy, setBulkBusy] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [channelOpen, setChannelOpen] = useState(false);

  const load = useCallback(() => {
    api<AdminProduct[]>("/admin/products")
      .then(setProducts)
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  // Dashboard’dagi "Mahsulot qo‘shish" orqali kelganda URL’dagi belgini olib tashlaymiz
  useEffect(() => {
    if (startWithNew) onNewHandled();
  }, [startWithNew, onNewHandled]);

  const replace = useCallback((product: AdminProduct) => {
    setProducts((list) => {
      if (!list) return [product];
      const exists = list.some((p) => p.id === product.id);
      return exists
        ? list.map((p) => (p.id === product.id ? product : p))
        : [...list, product];
    });
    invalidateProducts();
  }, []);

  const saved = (product: AdminProduct) => {
    replace(product);
    setEditing(null);
  };

  const toggleActive = async (p: AdminProduct) => {
    setBusyId(p.id);
    setError(null);
    try {
      replace(
        await api<AdminProduct>(`/admin/products/${p.id}`, {
          method: "PATCH",
          json: { is_active: !p.is_active },
        }),
      );
      toast(
        p.is_active
          ? `«${p.name}» saytdan yashirildi`
          : `«${p.name}» saytda ko‘rsatildi`,
        "info",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (p: AdminProduct) => {
    const ok = await confirm({
      title: "Mahsulot o‘chirilsinmi?",
      message: (
        <>
          «<b className="text-slate-800">{p.name}</b>» butunlay o‘chiriladi.
          Buyurtmalar tarixi saqlanib qoladi.
          <span className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            💡 Vaqtincha yashirish uchun «Saytda» tugmasidan foydalaning.
          </span>
        </>
      ),
      confirmText: "Ha, o‘chirish",
      tone: "danger",
    });
    if (!ok) return;
    setBusyId(p.id);
    setError(null);
    try {
      await api(`/admin/products/${p.id}`, { method: "DELETE" });
      setProducts((list) => list?.filter((x) => x.id !== p.id) ?? null);
      setSelected((s) => {
        const n = new Set(s);
        n.delete(p.id);
        return n;
      });
      invalidateProducts();
      toast(`«${p.name}» o‘chirildi`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  /** Ko‘p mahsulotga bir xil o‘zgarish (5 tadan parallel) */
  const bulkPatch = async (
    items: AdminProduct[],
    body: (p: AdminProduct) => Record<string, unknown> | null,
  ) => {
    const jobs = items.map((p) => ({ p, json: body(p) })).filter((j) => j.json);
    setBulkBusy({ done: 0, total: jobs.length });
    setError(null);
    let done = 0;
    let failed = 0;
    const queue = [...jobs];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          replace(
            await api<AdminProduct>(`/admin/products/${job.p.id}`, {
              method: "PATCH",
              json: job.json,
            }),
          );
        } catch {
          failed++;
        }
        setBulkBusy({ done: ++done, total: jobs.length });
      }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    setBulkBusy(null);
    return { ok: jobs.length - failed, failed };
  };

  const bulkVisibility = async (active: boolean) => {
    const items = (products ?? []).filter(
      (p) => selected.has(p.id) && p.is_active !== active,
    );
    if (!items.length) return;
    const r = await bulkPatch(items, () => ({ is_active: active }));
    toast(
      `${r.ok} ta mahsulot ${active ? "saytda ko‘rsatildi" : "yashirildi"}${r.failed ? ` · ${r.failed} ta xato` : ""}`,
      r.failed ? "error" : "success",
    );
  };

  const applyBulkPrice = async (calc: (p: AdminProduct) => number) => {
    const items = (products ?? []).filter((p) => selected.has(p.id));
    setBulkPrice(false);
    const r = await bulkPatch(items, (p) => {
      const price = calc(p);
      if (price === p.price || price <= 0) return null;
      return p.old_price && p.old_price <= price
        ? { price, old_price: null }
        : { price };
    });
    toast(
      `${r.ok} ta mahsulot narxi yangilandi${r.failed ? ` · ${r.failed} ta xato` : ""}`,
      r.failed ? "error" : "success",
    );
  };

  /** Telegram guruhga e'lon (backend navbat bilan, pauza qo'yib yuboradi) */
  const postToChannel = async (items: AdminProduct[]) => {
    const visible = items.filter((p) => p.is_active && p.stock !== 0);
    if (!visible.length)
      return toast(
        "Faqat saytda ko‘rinadigan va tugamagan mahsulotlar yuboriladi",
        "error",
      );
    if (
      visible.length > 1 &&
      !(await confirm({
        title: `${visible.length} ta e’lon yuborilsinmi?`,
        message: `Telegram guruhga har ~4 soniyada bittadan yuboriladi (taxminan ${Math.max(1, Math.ceil((visible.length * 4) / 60))} daqiqa).`,
        confirmText: "Ha, yuborish",
        tone: "primary",
      }))
    )
      return;
    try {
      const s = await api<ChannelState>("/admin/channel/post", {
        method: "POST",
        json: { ids: visible.map((p) => p.id) },
      });
      toast(
        visible.length === 1
          ? `«${visible[0].name}» guruhga yuborilmoqda`
          : `${visible.length} ta e’lon navbatga qo‘shildi (navbatda: ${s.queue})`,
      );
      setSelected(new Set());
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  /* ---------- Filtrlash ---------- */

  const all = useMemo(() => products ?? [], [products]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length };
    for (const p of all) c[p.source] = (c[p.source] ?? 0) + 1;
    return c;
  }, [all]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all
      .filter(
        (p) =>
          (!q ||
            p.name.toLowerCase().includes(q) ||
            p.id.toLowerCase().includes(q) ||
            (p.brand ?? "").toLowerCase().includes(q)) &&
          (source === "all" || p.source === source) &&
          (category === "all" || p.category === category) &&
          (visibility === "all" ||
            (visibility === "on" ? p.is_active : !p.is_active)) &&
          (stock === "all" ||
            (stock === "out"
              ? p.stock === 0
              : stock === "low"
                ? p.stock !== null && p.stock > 0 && p.stock <= 3
                : p.stock !== 0)),
      )
      .sort((a, b) => SORTERS[sort.key](a, b) * sort.dir);
  }, [all, query, source, category, visibility, stock, sort]);

  const filterKey = JSON.stringify([
    query,
    source,
    category,
    visibility,
    stock,
    sort,
    pageSize,
  ]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = paging.key === filterKey ? Math.min(paging.page, pages - 1) : 0;
  const setPage = (n: number) => setPaging({ key: filterKey, page: n });
  const rows = filtered.slice(page * pageSize, page * pageSize + pageSize);
  const filtersOn =
    query ||
    source !== "all" ||
    category !== "all" ||
    visibility !== "all" ||
    stock !== "all";
  const reset = () => {
    setQuery("");
    setSource("all");
    setCategory("all");
    setVisibility("all");
    setStock("all");
  };

  const allOnPage = rows.length > 0 && rows.every((p) => selected.has(p.id));
  const togglePage = () =>
    setSelected((s) => {
      const n = new Set(s);
      rows.forEach((p) => (allOnPage ? n.delete(p.id) : n.add(p.id)));
      return n;
    });
  const toggleOne = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const sortBy = (key: SortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === 1 ? -1 : 1 }
        : { key, dir: key === "name" || key === "sort_order" ? 1 : -1 },
    );

  const stats = {
    on: all.filter((p) => p.is_active).length,
    off: all.filter((p) => !p.is_active).length,
    out: all.filter((p) => p.stock === 0).length,
  };

  return (
    <div className="space-y-5">
      {/* Sarlavha */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Mahsulotlar
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Narxni o‘zgartirish uchun jadvaldagi narx ustiga bosing
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setChannelOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-sky-600 shadow-sm ring-1 ring-slate-200 transition hover:bg-sky-50"
          >
            <Send className="size-4" /> Telegram guruh
          </button>
          <button
            onClick={() => setEditing("new")}
            className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark"
          >
            <Plus className="size-4" /> Mahsulot qo‘shish
          </button>
        </div>
      </div>

      {/* Qisqa ko‘rsatkichlar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat
          label="Jami"
          value={all.length}
          tone="text-slate-800"
          onClick={reset}
        />
        <MiniStat
          label="Saytda"
          value={stats.on}
          tone="text-emerald-600"
          dot="bg-emerald-500"
          onClick={() => setVisibility("on")}
          active={visibility === "on"}
        />
        <MiniStat
          label="Yashirin"
          value={stats.off}
          tone="text-slate-500"
          dot="bg-slate-400"
          onClick={() => setVisibility("off")}
          active={visibility === "off"}
        />
        <MiniStat
          label="Tugagan"
          value={stats.out}
          tone="text-rose-600"
          dot="bg-rose-500"
          onClick={() => setStock("out")}
          active={stock === "out"}
        />
      </div>

      {/* Filtrlar */}
      <div className="rounded-3xl bg-white p-4 shadow-sm ring-1 ring-slate-100 sm:p-5">
        <div className="flex flex-wrap gap-2">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              onClick={() => setSource(s.id)}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                source === s.id
                  ? "bg-brand text-white shadow-md shadow-blue-600/20"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span
                className={`size-2 rounded-full ${source === s.id ? "bg-white" : s.dot}`}
              />
              {s.label}
              <span
                className={`rounded-md px-1.5 text-xs ${source === s.id ? "bg-white/20" : "bg-white text-slate-500"}`}
              >
                {counts[s.id] ?? 0}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nomi, brendi yoki ID bo‘yicha qidirish…"
              className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          </label>
          <Select value={category} onChange={setCategory} label="Kategoriya">
            {catalogCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id === "all" ? "Kategoriya: hammasi" : c.label}
              </option>
            ))}
          </Select>
          <Select
            value={visibility}
            onChange={(v) => setVisibility(v as Visibility)}
            label="Holat"
          >
            <option value="all">Holat: hammasi</option>
            <option value="on">Saytda</option>
            <option value="off">Yashirin</option>
          </Select>
          <Select
            value={stock}
            onChange={(v) => setStock(v as StockFilter)}
            label="Qoldiq"
          >
            <option value="all">Qoldiq: hammasi</option>
            <option value="in">Mavjud</option>
            <option value="low">Kam qolgan (≤ 3)</option>
            <option value="out">Tugagan</option>
          </Select>
          <Select
            value={`${sort.key}:${sort.dir}`}
            onChange={(v) =>
              setSort({
                key: v.split(":")[0] as SortKey,
                dir: Number(v.split(":")[1]) as 1 | -1,
              })
            }
            label="Saralash"
          >
            <option value="sort_order:1">Tartib bo‘yicha</option>
            <option value="price:1">Arzonidan qimmatiga</option>
            <option value="price:-1">Qimmatidan arzoniga</option>
            <option value="profit:-1">Foyda — ko‘pi</option>
            <option value="profit:1">Foyda — kami</option>
            <option value="sold:-1">Ko‘p sotilgan</option>
            <option value="name:1">Nomi (A–Z)</option>
          </Select>
        </div>

        {filtersOn && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <Filter className="size-4 text-slate-400" />
            <span className="text-slate-500">
              Topildi: <b className="text-slate-800">{filtered.length}</b> ta
            </span>
            <button
              onClick={reset}
              className="ml-1 flex items-center gap-1 rounded-lg px-2 py-1 font-semibold text-brand hover:bg-brand-soft"
            >
              <Close className="size-3.5" /> Filtrlarni tozalash
            </button>
          </div>
        )}
      </div>

      {error && <ErrorText text={error} />}

      {/* Tanlanganlar bilan amallar */}
      {selected.size > 0 && (
        <div className="sticky top-[84px] z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl keep-light">
          <span className="font-semibold">
            Tanlandi:{" "}
            <span className="rounded-md bg-white/15 px-2 py-0.5">
              {selected.size}
            </span>
          </span>
          {bulkBusy ? (
            <div className="flex flex-1 items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{
                    width: `${(bulkBusy.done / Math.max(1, bulkBusy.total)) * 100}%`,
                  }}
                />
              </div>
              <span className="text-xs text-white/70">
                {bulkBusy.done} / {bulkBusy.total}
              </span>
            </div>
          ) : (
            <>
              <span className="flex-1" />
              <BulkButton onClick={() => setBulkPrice(true)}>
                💰 Narxni o‘zgartirish
              </BulkButton>
              <BulkButton
                onClick={() =>
                  postToChannel(
                    (products ?? []).filter((p) => selected.has(p.id)),
                  )
                }
              >
                📢 Guruhga yuborish
              </BulkButton>
              <BulkButton onClick={() => bulkVisibility(true)}>
                <Eye className="size-4" /> Saytda ko‘rsatish
              </BulkButton>
              <BulkButton onClick={() => bulkVisibility(false)}>
                <EyeOff className="size-4" /> Yashirish
              </BulkButton>
              <button
                onClick={() => setSelected(new Set())}
                className="rounded-lg px-2.5 py-1.5 text-white/70 hover:bg-white/10 hover:text-white"
              >
                Bekor qilish
              </button>
            </>
          )}
        </div>
      )}

      {/* Jadval */}
      <div className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-100">
        {!products && !error ? (
          <div className="space-y-px">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-16 animate-pulse bg-slate-50" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-4xl">🔍</p>
            <p className="mt-3 font-semibold">Hech narsa topilmadi</p>
            <p className="mt-1 text-sm text-slate-500">
              Filtrlarni o‘zgartirib ko‘ring.
            </p>
            {filtersOn && (
              <button
                onClick={reset}
                className="mt-4 rounded-xl bg-brand-soft px-4 py-2 text-sm font-semibold text-brand"
              >
                Filtrlarni tozalash
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50/70 text-xs text-slate-500">
                <tr>
                  <th className="w-12 py-3 pl-5">
                    <Checkbox
                      checked={allOnPage}
                      onChange={togglePage}
                      label="Sahifadagi barchasini tanlash"
                    />
                  </th>
                  <Th sort={sort} k="name" onSort={sortBy}>
                    Mahsulot
                  </Th>
                  <th className="px-3 py-3 font-semibold">Manba</th>
                  <th className="px-3 py-3 font-semibold">Saytda</th>
                  <Th sort={sort} k="stock" onSort={sortBy}>
                    Qoldiq
                  </Th>
                  <Th sort={sort} k="sold" onSort={sortBy} right>
                    Sotilgan
                  </Th>
                  <th className="px-3 py-3 text-right font-semibold">
                    Tannarx
                  </th>
                  <Th sort={sort} k="price" onSort={sortBy} right>
                    Narx
                  </Th>
                  <Th sort={sort} k="profit" onSort={sortBy} right>
                    Foyda
                  </Th>
                  <th className="py-3 pl-3 pr-5 text-right font-semibold">
                    Amallar
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((p) => {
                  const cat = catalogCategories.find(
                    (c) => c.id === p.category,
                  );
                  const badge = p.badge && badgeStyles[p.badge];
                  const profit = profitOf(p);
                  const isSel = selected.has(p.id);
                  const busy = busyId === p.id;
                  const unit =
                    p.duration_unit === "day"
                      ? "kun"
                      : p.duration_unit === "item"
                        ? "dona"
                        : "oy";
                  return (
                    <tr
                      key={p.id}
                      className={`group transition ${isSel ? "bg-brand-soft/60" : "hover:bg-slate-50/80"}`}
                    >
                      <td className="py-3 pl-5">
                        <Checkbox
                          checked={isSel}
                          onChange={() => toggleOne(p.id)}
                          label={`${p.name} — tanlash`}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div
                          className={`flex items-center gap-3 ${p.is_active ? "" : "opacity-60"}`}
                        >
                          <div className="size-10 shrink-0 overflow-hidden rounded-xl text-[10px]">
                            {toCatalogProduct(p).logo}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p
                                className="max-w-[340px] truncate font-semibold text-slate-800"
                                title={p.name}
                              >
                                {p.name}
                              </p>
                              {badge && (
                                <span
                                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs text-slate-400">
                              {cat?.label ?? p.category} ·{" "}
                              {p.durations.join("/")} {unit} ·{" "}
                              <span className="font-mono">{p.id}</span>
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold ${SOURCE_PILL[p.source]}`}
                        >
                          {SOURCES.find((s) => s.id === p.source)?.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <Switch
                          on={p.is_active}
                          disabled={busy}
                          onChange={() => toggleActive(p)}
                        />
                      </td>
                      <td className="px-3 py-3">
                        <StockCell
                          product={p}
                          onItems={() => setItemsFor(p.id)}
                        />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-slate-600">
                        {p.sold_count}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right text-slate-500">
                        {p.supplier_price != null
                          ? formatPrice(p.supplier_price)
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <PriceEditor
                          product={p}
                          onSaved={replace}
                          onError={setError}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        {profit == null ? (
                          <span className="text-slate-300">—</span>
                        ) : (
                          <span
                            className={`rounded-lg px-2 py-1 text-xs font-bold ${
                              profit < 0
                                ? "bg-rose-50 text-rose-600"
                                : profit === 0
                                  ? "bg-slate-100 text-slate-500"
                                  : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {signed(profit)}
                            {p.supplier_price ? (
                              <span className="ml-1 font-medium opacity-70">
                                {Math.round((profit / p.supplier_price) * 100)}%
                              </span>
                            ) : null}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-5">
                        <div className="flex justify-end gap-1">
                          <IconButton
                            label="Telegram guruhga yuborish"
                            disabled={busy || !p.is_active || p.stock === 0}
                            onClick={() => postToChannel([p])}
                          >
                            <Send className="size-4" />
                          </IconButton>
                          <IconButton
                            label="Tahrirlash"
                            disabled={busy}
                            onClick={() => setEditing(p)}
                          >
                            <Pencil className="size-4" />
                          </IconButton>
                          <IconButton
                            label="O‘chirish"
                            disabled={busy}
                            danger
                            onClick={() => remove(p)}
                          >
                            <Trash className="size-4" />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Sahifalash */}
        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5 text-sm">
            <div className="flex items-center gap-2 text-slate-500">
              <span>
                {page * pageSize + 1}–
                {Math.min(filtered.length, (page + 1) * pageSize)} /{" "}
                <b className="text-slate-700">{filtered.length}</b>
              </span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm outline-none focus:border-brand"
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n} tadan
                  </option>
                ))}
              </select>
            </div>
            <Pager page={page} pages={pages} onPage={setPage} />
          </div>
        )}
      </div>

      {products && products.some((p) => p.is_active) && (
        <p className="text-xs text-slate-400">
          O‘zgarishlar saytda darhol ko‘rinadi:{" "}
          <Link
            href="/mahsulotlar"
            target="_blank"
            className="font-semibold text-brand hover:underline"
          >
            katalogni ochish
          </Link>
        </p>
      )}

      {bulkPrice && (
        <BulkPriceDialog
          items={(products ?? []).filter((p) => selected.has(p.id))}
          onClose={() => setBulkPrice(false)}
          onApply={applyBulkPrice}
        />
      )}

      {channelOpen && (
        <ChannelDialog
          sampleId={
            (products ?? []).find((p) => selected.has(p.id) && p.is_active)
              ?.id ??
            (products ?? []).find((p) => p.is_active && p.source !== "moonum")
              ?.id ??
            null
          }
          onClose={() => setChannelOpen(false)}
        />
      )}

      {itemsFor && products?.find((p) => p.id === itemsFor) && (
        <DeliveryItemsDialog
          product={products.find((p) => p.id === itemsFor)!}
          onClose={() => setItemsFor(null)}
          onStockChange={(s) =>
            setProducts(
              (list) =>
                list?.map((x) =>
                  x.id === itemsFor ? { ...x, stock: s } : x,
                ) ?? null,
            )
          }
        />
      )}

      {editing && (
        <ProductForm
          product={editing === "new" ? null : editing}
          takenIds={(products ?? []).map((p) => p.id)}
          nextSortOrder={
            Math.max(0, ...(products ?? []).map((p) => p.sort_order)) + 1
          }
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </div>
  );
}

/* ---------- Kichik bo‘laklar ---------- */

function MiniStat({
  label,
  value,
  tone,
  dot,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone: string;
  dot?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center justify-between rounded-2xl bg-white px-4 py-3.5 text-left shadow-sm ring-1 transition hover:ring-brand/40 ${
        active ? "ring-2 ring-brand" : "ring-slate-100"
      }`}
    >
      <span className="flex items-center gap-2 text-sm text-slate-500">
        {dot && <span className={`size-2 rounded-full ${dot}`} />}
        {label}
      </span>
      <span className={`text-xl font-extrabold ${tone}`}>{value}</span>
    </button>
  );
}

function Select({
  value,
  onChange,
  label,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="relative block">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`h-11 w-full appearance-none rounded-xl border bg-white pl-3.5 pr-9 text-sm font-medium outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10 ${
          value.startsWith("all") || value === "sort_order:1"
            ? "border-slate-200 text-slate-600"
            : "border-brand/50 text-brand"
        }`}
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
    </label>
  );
}

function Th({
  k,
  sort,
  onSort,
  right,
  children,
}: {
  k: SortKey;
  sort: Sort;
  onSort: (k: SortKey) => void;
  right?: boolean;
  children: ReactNode;
}) {
  const active = sort.key === k;
  return (
    <th className={`px-3 py-3 font-semibold ${right ? "text-right" : ""}`}>
      <button
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 transition hover:text-slate-800 ${active ? "text-brand" : ""}`}
      >
        {children}
        <span className={`text-[10px] ${active ? "" : "opacity-30"}`}>
          {active && sort.dir === -1 ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
}

function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={onChange}
      aria-label={label}
      className="size-4 cursor-pointer rounded border-slate-300 accent-[#1557ff]"
    />
  );
}

function Switch({
  on,
  disabled,
  onChange,
}: {
  on: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={
        on
          ? "Saytda — yashirish uchun bosing"
          : "Yashirin — saytda ko‘rsatish uchun bosing"
      }
      disabled={disabled}
      onClick={onChange}
      className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-emerald-500" : "bg-slate-300"}`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

function StockCell({
  product: p,
  onItems,
}: {
  product: AdminProduct;
  onItems: () => void;
}) {
  const pill =
    p.stock === null ? (
      <span className="whitespace-nowrap rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-500">
        ∞ Cheksiz
      </span>
    ) : p.stock === 0 ? (
      <span className="whitespace-nowrap rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-600">
        Tugagan
      </span>
    ) : (
      <span
        className={`whitespace-nowrap rounded-lg px-2 py-1 text-xs font-semibold ${p.stock <= 3 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}
      >
        {p.stock} ta
      </span>
    );
  if (p.delivery_mode !== "auto") return pill;
  return (
    <button
      onClick={onItems}
      title="Havolalar (avtomatik topshiriladigan kodlar)"
      className="flex items-center gap-1 transition hover:opacity-80"
    >
      {pill}
      <span className="text-xs">🔗</span>
    </button>
  );
}

function IconButton({
  label,
  danger,
  disabled,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid size-9 place-items-center rounded-lg transition disabled:opacity-50 ${
        danger
          ? "text-slate-400 hover:bg-rose-50 hover:text-rose-600"
          : "text-slate-400 hover:bg-brand-soft hover:text-brand"
      }`}
    >
      {children}
    </button>
  );
}

function BulkButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 font-semibold transition hover:bg-white/20"
    >
      {children}
    </button>
  );
}

function Pager({
  page,
  pages,
  onPage,
}: {
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  const nums = Array.from(
    new Set(
      [0, page - 1, page, page + 1, pages - 1].filter(
        (n) => n >= 0 && n < pages,
      ),
    ),
  ).sort((a, b) => a - b);
  const btn =
    "grid size-9 place-items-center rounded-lg text-sm font-semibold transition disabled:opacity-40";
  return (
    <div className="flex items-center gap-1">
      <button
        className={`${btn} hover:bg-slate-100`}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        aria-label="Oldingi"
      >
        <ChevronLeft className="size-4" />
      </button>
      {nums.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - nums[i - 1] > 1 && (
            <span className="px-1 text-slate-400">…</span>
          )}
          <button
            className={`${btn} ${n === page ? "bg-brand text-white shadow-md shadow-blue-600/25" : "hover:bg-slate-100"}`}
            onClick={() => onPage(n)}
          >
            {n + 1}
          </button>
        </span>
      ))}
      <button
        className={`${btn} hover:bg-slate-100`}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
        aria-label="Keyingi"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/* ---------- Narxni joyida tahrirlash ---------- */

/** Bosing → yozing → Enter (yoki tashqariga bosing). Esc — bekor qilish. */
function PriceEditor({
  product: p,
  onSaved,
  onError,
}: {
  product: AdminProduct;
  onSaved: (p: AdminProduct) => void;
  onError: (msg: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(false);
  const { toast } = useDialog();

  const save = async () => {
    const price = Number(value.replace(/\D/g, ""));
    if (!price || price === p.price) {
      setEditing(false);
      return;
    }
    setBusy(true);
    onError(null);
    try {
      // Eski (chizilgan) narx yangi narxdan katta bo‘lmasa, u olib tashlanadi
      const json: Record<string, number | null> = { price };
      if (p.old_price && p.old_price <= price) json.old_price = null;
      const updated = await api<AdminProduct>(`/admin/products/${p.id}`, {
        method: "PATCH",
        json,
      });
      onSaved(updated);
      toast(
        <>
          «{p.name}»:{" "}
          <s className="whitespace-nowrap text-slate-400">
            {formatPrice(p.price)}
          </s>{" "}
          →{" "}
          <b className="whitespace-nowrap">{formatPrice(updated.price)} so‘m</b>
        </>,
      );
      setEditing(false);
      setFlash(true);
      setTimeout(() => setFlash(false), 1500);
    } catch (e) {
      onError(`${p.name}: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const digits = Number(value.replace(/\D/g, "")) || 0;
  const liveProfit =
    editing && p.supplier_price != null ? digits - p.supplier_price : null;

  if (editing) {
    return (
      <div className="inline-flex flex-col items-end">
        <input
          autoFocus
          inputMode="numeric"
          value={value ? formatPrice(digits) : ""}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))}
          onFocus={(e) => e.target.select()}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setEditing(false);
          }}
          disabled={busy}
          className="h-9 w-32 rounded-lg border border-brand bg-white px-2.5 text-right text-sm font-bold outline-none ring-4 ring-brand/10 disabled:opacity-60"
        />
        {liveProfit != null && (
          <span
            className={`mt-0.5 text-[11px] font-semibold ${liveProfit < 0 ? "text-rose-600" : "text-emerald-600"}`}
          >
            foyda {signed(liveProfit)}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={() => {
          setValue(String(p.price));
          setEditing(true);
        }}
        title="Narxni o‘zgartirish uchun bosing"
        className={`group/price inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 font-bold ring-1 ring-transparent transition hover:bg-brand-soft hover:text-brand hover:ring-brand/20 ${
          flash ? "bg-emerald-50 text-emerald-700" : ""
        }`}
      >
        {flash && "✓ "}
        {formatPrice(p.price)} so‘m
        <Pencil className="size-3.5 text-slate-300 transition group-hover/price:text-brand" />
      </button>
      {p.old_price && (
        <span className="px-2.5 text-[11px] text-slate-400 line-through">
          {formatPrice(p.old_price)}
        </span>
      )}
    </div>
  );
}

/* ---------- Ommaviy narx o‘zgartirish ---------- */

function BulkPriceDialog({
  items,
  onClose,
  onApply,
}: {
  items: AdminProduct[];
  onClose: () => void;
  onApply: (calc: (p: AdminProduct) => number) => void;
}) {
  const [mode, setMode] = useState<"percent" | "markup">("percent");
  const [percent, setPercent] = useState(10);
  const [round, setRound] = useState(500);

  const roundTo = (n: number) => Math.max(round, Math.round(n / round) * round);
  const calc = (p: AdminProduct) =>
    mode === "percent"
      ? roundTo(p.price * (1 + percent / 100))
      : p.supplier_price != null
        ? roundTo(p.supplier_price * (1 + percent / 100))
        : p.price;
  const preview = items.slice(0, 6);
  const skipped =
    mode === "markup"
      ? items.filter((p) => p.supplier_price == null).length
      : 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl animate-[pop_.22s_ease-out]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Narxni o‘zgartirish</h2>
            <p className="text-sm text-slate-500">
              {items.length} ta tanlangan mahsulot
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
            aria-label="Yopish"
          >
            <Close className="size-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-semibold">
          {(
            [
              ["percent", "Joriy narxdan ±%"],
              ["markup", "Tannarxga ustama %"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              className={`rounded-lg py-2 transition ${mode === id ? "bg-white text-brand shadow" : "text-slate-500"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(mode === "percent"
            ? [-20, -10, -5, 5, 10, 20]
            : [5, 10, 15, 20, 30, 50]
          ).map((n) => (
            <button
              key={n}
              onClick={() => setPercent(n)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 transition ${
                percent === n
                  ? "bg-brand text-white ring-brand"
                  : "text-slate-600 ring-slate-200 hover:ring-brand/40"
              }`}
            >
              {n > 0 && mode === "percent" ? "+" : ""}
              {n}%
            </button>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="text-sm">
            <span className="text-slate-500">Foiz</span>
            <div className="relative mt-1">
              <input
                type="number"
                value={percent}
                onChange={(e) => setPercent(Number(e.target.value))}
                className="h-11 w-full rounded-xl border border-slate-200 px-3 pr-8 font-semibold outline-none focus:border-brand focus:ring-4 focus:ring-brand/10"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                %
              </span>
            </div>
          </label>
          <label className="text-sm">
            <span className="text-slate-500">Yaxlitlash</span>
            <select
              value={round}
              onChange={(e) => setRound(Number(e.target.value))}
              className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-semibold outline-none focus:border-brand"
            >
              {[100, 500, 1000].map((n) => (
                <option key={n} value={n}>
                  {formatPrice(n)} so‘mgacha
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-5 rounded-2xl bg-slate-50 p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Ko‘rinishi
          </p>
          <ul className="space-y-1.5 text-sm">
            {preview.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-slate-600">
                  {p.name}
                </span>
                <span className="whitespace-nowrap text-slate-400 line-through">
                  {formatPrice(p.price)}
                </span>
                <span className="text-slate-400">→</span>
                <b className="whitespace-nowrap">{formatPrice(calc(p))} so‘m</b>
              </li>
            ))}
            {items.length > preview.length && (
              <li className="text-xs text-slate-400">
                … va yana {items.length - preview.length} ta
              </li>
            )}
          </ul>
          {skipped > 0 && (
            <p className="mt-2 text-xs text-amber-700">
              ⚠️ {skipped} tasida tannarx yo‘q — ular o‘zgarmaydi.
            </p>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-xl px-5 py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
          >
            Bekor qilish
          </button>
          <button
            onClick={() => onApply(calc)}
            disabled={!percent && mode === "percent"}
            className="rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:bg-brand-dark disabled:opacity-50"
          >
            {items.length} ta narxni yangilash
          </button>
        </div>
      </div>
    </div>
  );
}
