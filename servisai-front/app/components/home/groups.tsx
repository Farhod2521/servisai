"use client";

import type { ReactNode } from "react";
import type { Product, ProductCategory } from "../../lib/api";
import { isShown, type ShowroomLogo } from "../../lib/showroom";
import { brandLogo, catalogCategories, isSoldOut, toCatalogProduct } from "../../mahsulotlar/catalog-data";
import { tr } from "../../lib/i18n";

/** Har bo‘limning neon rangi (ombordagi ramka, chiziq va tugmalar) */
export const CAT_COLORS: Record<string, string> = {
  chat: "#34d399",
  design: "#22d3ee",
  code: "#a78bfa",
  office: "#ffb648",
  social: "#38a8ff",
  other: "#ff7ab6",
};

export type ShowItem = {
  key: string;
  isBrand: boolean; // false — brendi yo‘q yakka mahsulot
  name: string;
  logo: ReactNode;
  price: number | null;
  count: number;
  href: string;
  soldOut: boolean;
};
export type ShowGroup = { id: ProductCategory; label: string; icon: ReactNode; color: string; items: ShowItem[] };

/** Mahsulotlar → bo‘limlar → brendlar (eng arzon narx, tariflar soni). Tartib — admin bergan tartib */
export function groupProducts(products: Product[]): ShowGroup[] {
  const groups: ShowGroup[] = [];
  for (const c of catalogCategories) {
    if (c.id === "all") continue;
    const map = new Map<string, ShowItem>();
    for (const raw of products) {
      if (raw.category !== c.id) continue;
      const p = toCatalogProduct(raw);
      const k = p.brand ?? p.id;
      const cur = map.get(k);
      const ok = !isSoldOut(p);
      if (!cur) {
        map.set(k, {
          key: k,
          isBrand: Boolean(p.brand),
          name: tr(p.brand) ?? p.name,
          logo: p.brand ? brandLogo(p.brand, p.logo_url) : p.logo,
          price: ok ? p.price : null,
          count: 1,
          href: p.brand ? `/mahsulotlar?brend=${encodeURIComponent(p.brand)}` : `/mahsulotlar/${p.id}`,
          soldOut: !ok,
        });
      } else {
        cur.count += 1;
        if (ok && (cur.price === null || p.price < cur.price)) cur.price = p.price;
        if (ok) cur.soldOut = false;
      }
    }
    const items = [...map.values()];
    if (items.length) groups.push({ id: c.id as ProductCategory, label: tr(c.label), icon: c.icon, color: CAT_COLORS[c.id] ?? "#22d3ee", items });
  }
  return groups;
}

/** Vitrinada aylanadiganlar: admin o‘chirganlari chiqmaydi, yuklangan rasm standart logo o‘rniga qo‘yiladi */
export function showcaseGroups(groups: ShowGroup[], logos: ShowroomLogo[]): ShowGroup[] {
  const byKey = new Map(logos.map((l) => [l.key, l]));
  return groups
    .map((g) => ({
      ...g,
      items: g.items
        .filter((it, i) => isShown(byKey.get(it.key), i))
        .map((it) => {
          const src = byKey.get(it.key)?.image_url;
          return src ? { ...it, logo: <CustomLogo src={src} name={it.name} /> } : it;
        }),
    }))
    .filter((g) => g.items.length > 0);
}

export function CustomLogo({ src, name }: { src: string; name: string }) {
  return (
    <div className="size-full overflow-hidden rounded-[24%]">
      {/* eslint-disable-next-line @next/next/no-img-element -- admin yuklagan logotip */}
      <img src={src} alt={name} className="size-full object-contain" />
    </div>
  );
}
