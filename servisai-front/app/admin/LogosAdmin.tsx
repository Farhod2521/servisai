"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDialog } from "../components/Dialogs";
import { CustomLogo, groupProducts, type ShowItem } from "../components/home/groups";
import { CloudUpload, Search, Trash } from "../components/icons";
import { api } from "../lib/api";
import { useProducts } from "../lib/products";
import { isShown, type ShowroomLogo } from "../lib/showroom";
import { ErrorText } from "../profil/ui";

type Filter = "all" | "shown" | "missing" | "custom";
const MAX_SIDE = 1024;
const GOOD_SIDE = 400;

/** Katta rasmni brauzerda 1024 px gacha kichraytiradi (server chegarasi — 2 MB) va o‘lchamini aytadi */
async function prepare(file: File): Promise<{ file: Blob; side: number }> {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("Rasm ochilmadi. PNG, JPG yoki WEBP fayl tanlang");
  const side = Math.max(bmp.width, bmp.height);
  if (side <= MAX_SIDE && file.size <= 1.5 * 1024 * 1024) return { file, side };
  const k = Math.min(1, MAX_SIDE / side);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/webp", 0.95));
  return { file: out ?? file, side };
}

/** Bosh sahifa vitrinasi logolari: brendga tiniq rasm yuklash va aylanishini yoqib-o‘chirish */
export default function LogosAdmin() {
  const { products, error: productsError } = useProducts();
  const [logos, setLogos] = useState<ShowroomLogo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const { confirm, toast } = useDialog();

  useEffect(() => {
    api<ShowroomLogo[]>("/showroom/logos", { cache: "no-store" })
      .then(setLogos)
      .catch((e: Error) => setError(e.message));
  }, []);

  const byKey = useMemo(() => new Map((logos ?? []).map((l) => [l.key, l])), [logos]);
  const groups = useMemo(
    () =>
      groupProducts(products ?? []).map((g) => ({
        ...g,
        rows: g.items.map((item, i) => ({ item, custom: byKey.get(item.key)?.image_url ?? null, shown: isShown(byKey.get(item.key), i) })),
      })),
    [products, byKey],
  );
  const rows = groups.flatMap((g) => g.rows);
  const counts: Record<Filter, number> = {
    all: rows.length,
    shown: rows.filter((r) => r.shown).length,
    missing: rows.filter((r) => r.shown && !r.custom).length,
    custom: rows.filter((r) => r.custom).length,
  };
  const match = (r: (typeof rows)[number]) =>
    r.item.name.toLowerCase().includes(q.trim().toLowerCase()) &&
    (filter === "all" || (filter === "shown" && r.shown) || (filter === "missing" && r.shown && !r.custom) || (filter === "custom" && !!r.custom));
  const visible = groups.map((g) => ({ ...g, rows: g.rows.filter(match) })).filter((g) => g.rows.length);

  const run = async (key: string, action: () => Promise<ShowroomLogo>, done: (l: ShowroomLogo) => void) => {
    setBusy(key);
    setError(null);
    try {
      const saved = await action();
      setLogos((l) => [...(l ?? []).filter((x) => x.key !== saved.key), saved]);
      done(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = (item: ShowItem, file: File) => {
    let small = false;
    return run(
      item.key,
      async () => {
        const ready = await prepare(file);
        small = ready.side < GOOD_SIDE;
        const body = new FormData();
        body.append("key", item.key);
        body.append("file", ready.file, "logo");
        return api<ShowroomLogo>("/admin/showroom/logos/image", { method: "POST", body });
      },
      () =>
        small
          ? toast(`${item.name}: saqlandi, lekin rasm kichik — xira ko‘rinishi mumkin`, "info")
          : toast(`${item.name}: yangi logo bosh sahifada`),
    );
  };

  const remove = async (item: ShowItem) => {
    const ok = await confirm({
      title: "Yuklangan rasm o‘chirilsinmi?",
      message: `${item.name} uchun yana standart logo ko‘rsatiladi.`,
      confirmText: "Ha, o‘chirish",
      tone: "danger",
    });
    if (ok) await run(item.key, () => api(`/admin/showroom/logos/image?key=${encodeURIComponent(item.key)}`, { method: "DELETE" }), () => toast("Rasm o‘chirildi"));
  };

  const toggle = (item: ShowItem, shown: boolean) =>
    run(item.key, () => api("/admin/showroom/logos", { method: "PUT", json: { key: item.key, shown } }), () =>
      toast(shown ? `${item.name} bosh sahifada aylanadi` : `${item.name} vitrinadan olindi`),
    );

  const loading = (!products || !logos) && !error && !productsError;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Logolar</h1>
        <p className="text-sm text-slate-500">Bosh sahifadagi 3D omborda aylanadigan logotiplar</p>
      </div>

      <div className="rounded-2xl bg-sky-50 px-5 py-4 text-sm leading-relaxed text-sky-900 ring-1 ring-sky-100">
        Brendga <b>kvadrat, kamida 512×512 px</b> rasm yuklang (PNG, JPG yoki WEBP) — u bosh sahifada xira standart logo o‘rnida aylanadi. Tugma
        orqali brendni vitrinada ko‘rsatasiz yoki olib tashlaysiz. Katalogdagi logolar o‘zgarmaydi.
      </div>

      {(error ?? productsError) && <ErrorText text={(error ?? productsError)!} />}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-64">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Brend qidirish"
            aria-label="Brend qidirish"
            className="w-full rounded-xl bg-white py-2.5 pl-10 pr-4 text-sm outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-brand"
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Saralash">
          {(
            [
              ["all", "Hammasi"],
              ["shown", "Aylanayotganlar"],
              ["missing", "Rasm kerak"],
              ["custom", "Rasm yuklangan"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              aria-pressed={filter === id}
              className={`rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                filter === id ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-brand"
              }`}
            >
              {label} <span className="opacity-70">{counts[id]}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="h-64 animate-pulse rounded-3xl bg-white" />
      ) : visible.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-slate-200 bg-white px-6 py-12 text-center text-sm text-slate-500">Mos brend topilmadi</p>
      ) : (
        visible.map((g) => (
          <section key={g.id} className="space-y-3">
            <h2 className="flex items-center gap-2 font-bold">
              <span className="size-2.5 rounded-full" style={{ background: g.color }} /> {g.label}
              <span className="text-sm font-medium text-slate-400">
                {g.items.length} ta brend, {groups.find((x) => x.id === g.id)!.rows.filter((r) => r.shown).length} tasi aylanadi
              </span>
            </h2>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {g.rows.map((r) => (
                <LogoCard
                  key={r.item.key}
                  {...r}
                  busy={busy === r.item.key}
                  onUpload={(f) => upload(r.item, f)}
                  onRemove={() => remove(r.item)}
                  onToggle={() => toggle(r.item, !r.shown)}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function LogoCard({
  item,
  custom,
  shown,
  busy,
  onUpload,
  onRemove,
  onToggle,
}: {
  item: ShowItem;
  custom: string | null;
  shown: boolean;
  busy: boolean;
  onUpload: (f: File) => void;
  onRemove: () => void;
  onToggle: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <li className={`flex items-center gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100 transition ${busy ? "pointer-events-none opacity-60" : ""}`}>
      <button
        onClick={() => input.current?.click()}
        title="Rasm tanlash"
        aria-label={`${item.name}: rasm tanlash`}
        className={`keep-light size-20 shrink-0 rounded-2xl bg-slate-100 p-1.5 ring-1 ring-slate-200 transition hover:ring-2 hover:ring-brand ${shown ? "" : "opacity-45 grayscale"}`}
      >
        {custom ? <CustomLogo src={custom} name={item.name} /> : item.logo}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-bold">{item.name}</p>
            <p className={`text-xs font-medium ${custom ? "text-emerald-700" : "text-slate-500"}`}>{custom ? "Rasm yuklangan" : "Standart logo"}</p>
          </div>
          <button
            role="switch"
            aria-checked={shown}
            aria-label={`${item.name}: bosh sahifada aylansin`}
            title={shown ? "Aylanyapti" : "Ko‘rsatilmaydi"}
            onClick={onToggle}
            className={`relative h-6 w-11 shrink-0 rounded-full transition ${shown ? "bg-emerald-500" : "bg-slate-300"}`}
          >
            <span className={`keep-light absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${shown ? "translate-x-5" : ""}`} />
          </button>
        </div>
        <div className="mt-2.5 flex gap-2">
          <button
            onClick={() => input.current?.click()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-brand-soft px-3 py-2 text-xs font-semibold text-brand transition hover:bg-brand hover:text-white"
          >
            <CloudUpload className="size-4" /> {busy ? "Saqlanmoqda…" : custom ? "Almashtirish" : "Rasm yuklash"}
          </button>
          {custom && (
            <button
              onClick={onRemove}
              aria-label={`${item.name}: yuklangan rasmni o‘chirish`}
              className="grid size-8 place-items-center rounded-lg text-rose-600 ring-1 ring-slate-200 transition hover:bg-rose-50"
            >
              <Trash className="size-4" />
            </button>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onUpload(f);
        }}
      />
    </li>
  );
}
