"use client";

import { useEffect, useState, type ReactNode } from "react";
import { api } from "../lib/api";

/** «Yordam / Admin» Telegram username — admin panel → Integratsiyalar → adminlardan tanlanadi */
const DEFAULT_SUPPORT = "Servisaiuz";
let cached: Promise<string> | null = null;

function loadSupport(): Promise<string> {
  cached ??= api<{ support?: string }>("/site/status")
    .then((s) => s.support || DEFAULT_SUPPORT)
    .catch(() => {
      cached = null;
      return DEFAULT_SUPPORT;
    });
  return cached;
}

export function useSupport(): string {
  const [username, setUsername] = useState(DEFAULT_SUPPORT);
  useEffect(() => {
    let alive = true;
    loadSupport().then((u) => alive && setUsername(u));
    return () => {
      alive = false;
    };
  }, []);
  return username;
}

/** Server komponentlar (Footer) ichida ishlatish uchun havola */
export default function SupportLink({
  className,
  label,
  children,
}: {
  className?: string;
  label?: string;
  children?: ReactNode;
}) {
  const username = useSupport();
  return (
    <a
      href={`https://t.me/${username}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className={className}
    >
      {children ?? `@${username}`}
    </a>
  );
}
