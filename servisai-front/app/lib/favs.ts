"use client";

import { useSyncExternalStore } from "react";

// Sevimlilar brauzerda (localStorage) saqlanadi: sahifa yangilansa ham yo‘qolmaydi.
// Har bir ro‘yxat o‘z kaliti bilan: "fav:products", "fav:fragment"...
const listeners = new Map<string, Set<() => void>>();
const cache = new Map<string, { raw: string; set: Set<string> }>();
const EMPTY: Set<string> = new Set();

function snapshot(key: string): Set<string> {
  const raw = localStorage.getItem(key) ?? "[]";
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.set;
  let set: Set<string>;
  try {
    set = new Set(JSON.parse(raw) as string[]);
  } catch {
    set = new Set();
  }
  cache.set(key, { raw, set });
  return set;
}

export function useFavs(key: string) {
  const favs = useSyncExternalStore(
    (cb) => {
      const set = listeners.get(key) ?? new Set();
      set.add(cb);
      listeners.set(key, set);
      window.addEventListener("storage", cb);
      return () => {
        set.delete(cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => snapshot(key),
    () => EMPTY,
  );
  const toggle = (id: string) => {
    const next = new Set(snapshot(key));
    if (next.has(id)) next.delete(id);
    else next.add(id);
    localStorage.setItem(key, JSON.stringify([...next]));
    listeners.get(key)?.forEach((f) => f());
  };
  return { favs, toggle };
}
