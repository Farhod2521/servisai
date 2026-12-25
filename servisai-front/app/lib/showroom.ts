"use client";

import { useEffect, useState } from "react";
import { api } from "./api";

/** Bosh sahifa vitrinasi sozlamasi: key — brend nomi (brendsiz mahsulotda — mahsulot id si) */
export type ShowroomLogo = {
  key: string;
  /** Admin yuklagan rasm; null — standart brend logosi */
  image_url: string | null;
  /** null — avtomatik (bo‘limdagi birinchi SHOW_DEFAULT ta), true — aylanadi, false — ko‘rsatilmaydi */
  shown: boolean | null;
};

export const SHOW_DEFAULT = 10;

/** Bo‘limdagi index-o‘rindagi brend vitrinada aylanadimi */
export const isShown = (logo: ShowroomLogo | undefined, index: number) => logo?.shown ?? index < SHOW_DEFAULT;

/** Yuklanguncha null; xato bo‘lsa — bo‘sh ro‘yxat (vitrina standart logolar bilan ishlayveradi) */
export function useShowroomLogos() {
  const [logos, setLogos] = useState<ShowroomLogo[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<ShowroomLogo[]>("/showroom/logos")
      .then((l) => alive && setLogos(l))
      .catch(() => alive && setLogos([]));
    return () => {
      alive = false;
    };
  }, []);
  return logos;
}
