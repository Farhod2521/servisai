"use client";

import { usePathname } from "next/navigation";
import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { getLang, setLang, setUzOnly, subscribeLang, tr, type Lang } from "../lib/i18n";

const LANGS: { id: Lang; label: string; name: string }[] = [
  { id: "uz", label: "UZ", name: "O‘zbekcha" },
  { id: "ru", label: "RU", name: "Русский" },
];

const useLang = () => useSyncExternalStore(subscribeLang, getLang, () => "uz" as Lang);

/** Til almashganda ichidagi sahifani qaytadan chizadi, shunda hamma tr(...) yangi tilda chiqadi */
export function LangRoot({ children }: { children: ReactNode }) {
  const lang = useLang();
  setUzOnly(Boolean(usePathname()?.startsWith("/admin")));
  return <Fragment key={lang}>{children}</Fragment>;
}

/** Headerdagi UZ / RU almashtirgichi */
export default function LangSwitch() {
  const lang = useLang();
  return (
    <div role="group" aria-label={tr("Til")} className="flex shrink-0 rounded-lg bg-slate-100 p-0.5">
      {LANGS.map((l) => (
        <button
          key={l.id}
          onClick={() => l.id !== lang && setLang(l.id)}
          aria-pressed={l.id === lang}
          title={l.name}
          lang={l.id}
          className={`rounded-md px-2 py-1.5 text-xs font-bold leading-none transition ${
            l.id === lang ? "bg-brand text-white shadow-sm" : "text-slate-500 hover:text-brand"
          }`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}
