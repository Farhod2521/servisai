"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { tr } from "../lib/i18n";
import { useDock } from "./dock";
import { Box, Home, Lightbulb, Phone, Shield } from "./icons";

const links = [
  { href: "/", label: "Bosh sahifa", icon: Home, color: "#22d3ee" },
  { href: "/mahsulotlar", label: "Mahsulotlar", icon: Box, color: "#34d399" },
  { href: "/#afzalliklar", label: "Afzalliklar", icon: Shield, color: "#a78bfa" },
  { href: "/#faq", label: "FAQ", icon: Lightbulb, color: "#ffd21f" },
  { href: "#aloqa", label: "Aloqa", icon: Phone, color: "#fb7185" },
];
const SHAPE = { top: 14, bottom: 70, r: 22, h: 36, d: 31, pad: 12 };

/** Ekranda ko‘rinib turgan bo‘lim (afzalliklar, faq, aloqa) menyuda ham belgilanadi */
function useSection() {
  const [section, setSection] = useState(-1);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      let found = -1;
      let picked = -1;
      if (scrollY > 0) {
        const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
        links.forEach((l, i) => {
          const id = l.href.split("#")[1];
          const top = id && document.getElementById(id)?.getBoundingClientRect().top;
          if (typeof top !== "number") return;
          if (top < innerHeight * (end ? 1 : 0.4)) found = i;
          // Sahifa oxirida bir nechta bo‘lim ko‘rinadi — bosilgani belgilanadi
          if (end && location.hash === `#${id}` && top >= 0 && top < innerHeight) picked = i;
        });
      }
      setSection(picked >= 0 ? picked : found);
    };
    const queue = () => {
      raf ||= requestAnimationFrame(read);
    };
    // Sahifa surilmasa ham (allaqachon oxirida) bosilgan havola hisobga olinadi
    let late = 0;
    const clicked = () => {
      clearTimeout(late);
      late = window.setTimeout(queue, 150);
    };
    queue();
    addEventListener("click", clicked);
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(late);
      removeEventListener("click", clicked);
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
    };
  }, []);
  return section;
}

/** Tepadagi menyu: ombordagi bo‘limlar paneli uslubida, tanlangan band ustida metall shar */
export default function NavDock({ id, className = "", onPick }: { id: string; className?: string; onPick?: () => void }) {
  const pathname = usePathname();
  const section = useSection();
  const page = links.findIndex((l) => l.href === pathname || (l.href !== "/" && pathname.startsWith(`${l.href}/`)));
  const active = section >= 0 ? section : page;
  const { root, path, ball } = useDock(SHAPE, active, links.length, "nav");
  const cur = links[active];

  return (
    <nav aria-label={tr("Menyu")} className={`nav-dock ${className}`}>
      <div ref={root} className="relative h-[74px]">
        <svg aria-hidden className="absolute inset-0 size-full overflow-visible">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--dock-1)" />
              <stop offset=".12" stopColor="var(--dock-2)" />
              <stop offset=".55" stopColor="var(--dock-3)" />
              <stop offset="1" stopColor="var(--dock-4)" />
            </linearGradient>
          </defs>
          <path ref={path} fill={`url(#${id})`} stroke="var(--dock-line)" strokeWidth="1.5" />
        </svg>
        <div className="absolute inset-x-3 bottom-1 top-3.5 grid grid-cols-5">
          {links.map(({ href, label, icon: Icon }, i) => (
            <Link
              key={href}
              href={href}
              onClick={onPick}
              aria-current={i === active ? (section >= 0 ? "location" : "page") : undefined}
              className={`flex min-w-0 flex-col items-center justify-end gap-1 rounded-2xl pb-2 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-brand ${
                i === active ? "text-[var(--dock-on)]" : "text-[var(--dock-ink)] hover:text-[var(--dock-on)]"
              }`}
            >
              <Icon className={`size-5 transition-opacity ${i === active ? "opacity-0" : ""}`} />
              <span className="whitespace-nowrap text-[10px] font-semibold leading-3 tracking-tight sm:text-[11px]">{tr(label)}</span>
            </Link>
          ))}
        </div>
        {cur && (
          <div
            ref={ball}
            className="pointer-events-none absolute top-0.5 grid size-10 -translate-x-1/2 place-items-center rounded-full"
            style={{
              background: "radial-gradient(circle at 32% 28%,#fff,#c4cad1 35%,#6b737c 70%,#d9dde2)",
              boxShadow: `0 0 18px ${cur.color}99, 0 5px 12px #0006`,
            }}
          >
            <span className="grid size-[30px] place-items-center rounded-full bg-[#071038]" style={{ color: cur.color }}>
              <cur.icon className="size-4" />
            </span>
          </div>
        )}
      </div>
    </nav>
  );
}
