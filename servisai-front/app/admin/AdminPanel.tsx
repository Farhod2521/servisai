"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "../components/auth/AuthProvider";
import UserMenu from "../components/auth/UserMenu";
import { Brand } from "../components/Header";
import {
  ArrowRight,
  Box,
  Close,
  Gift,
  Home,
  Layers,
  Lightbulb,
  Megaphone,
  Menu,
  Plug,
  Receipt,
  Send,
  Shield,
  Users,
} from "../components/icons";
import ThemeToggle from "../components/ThemeToggle";
import { api, type AdminStats } from "../lib/api";
import AnnouncementsAdmin from "./AnnouncementsAdmin";
import Dashboard from "./Dashboard";
import ProductsAdmin from "./ProductsAdmin";
import OrdersAdmin from "./OrdersAdmin";
import RewardsAdmin from "./RewardsAdmin";
import SiteSwitch from "./SiteSwitch";
import SuggestionsAdmin from "./SuggestionsAdmin";
import LogosAdmin from "./LogosAdmin";
import IntegrationsAdmin from "./IntegrationsAdmin";
import TelegramAdmin from "./TelegramAdmin";
import UsersAdmin from "./UsersAdmin";

const tabs = [
  { id: "dashboard", label: "Boshqaruv paneli", icon: Home, group: "Asosiy" },
  { id: "mahsulotlar", label: "Mahsulotlar", icon: Box, group: "Asosiy" },
  { id: "buyurtmalar", label: "Buyurtmalar", icon: Receipt, group: "Asosiy" },
  {
    id: "foydalanuvchilar",
    label: "Foydalanuvchilar",
    icon: Users,
    group: "Asosiy",
  },
  {
    id: "integratsiyalar",
    label: "Integratsiyalar",
    icon: Plug,
    group: "Integratsiyalar",
  },
  { id: "sovgalar", label: "Sovg‘alar", icon: Gift, group: "Marketing" },
  { id: "takliflar", label: "Takliflar", icon: Lightbulb, group: "Marketing" },
  {
    id: "yangiliklar",
    label: "Yangiliklar",
    icon: Megaphone,
    group: "Marketing",
  },
  { id: "logolar", label: "Logolar", icon: Layers, group: "Marketing" },
  { id: "telegram", label: "Telegram guruh", icon: Send, group: "Marketing" },
] as const;

const groups = ["Asosiy", "Integratsiyalar", "Marketing"].map((title) => ({
  title,
  tabs: tabs.filter((t) => t.group === title),
}));
export type AdminTab = (typeof tabs)[number]["id"];

export default function AdminPanel() {
  const { user, loading, openLogin } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: AdminTab =
    tabs.find((t) => t.id === params.get("tab"))?.id ?? "dashboard";
  const [badges, setBadges] = useState<Partial<Record<AdminTab, number>>>({});
  const [menuOpen, setMenuOpen] = useState(false);

  // Menyudagi raqamlar: kutayotgan buyurtmalar va javobsiz takliflar
  useEffect(() => {
    if (!user?.is_admin) return;
    api<AdminStats>("/admin/stats")
      .then((s) =>
        setBadges({
          buyurtmalar: s.orders_active,
          takliflar: s.suggestions_new,
        }),
      )
      .catch(() => {});
  }, [user?.is_admin, tab]);

  if (loading) return <div className="min-h-screen animate-pulse bg-white" />;

  if (!user || !user.is_admin) {
    return (
      <div className="grid min-h-screen place-items-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-100">
          <div className="flex justify-center">
            <Brand />
          </div>
          <div className="mx-auto mt-6 grid size-14 place-items-center rounded-full bg-brand-soft text-brand">
            <Shield className="size-7" />
          </div>
          <h1 className="mt-4 text-2xl font-bold">
            {user ? "Ruxsat yo‘q" : "Admin panel"}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            {user
              ? "Bu sahifa faqat administratorlar uchun. Telegram ID’ingiz ADMIN_TELEGRAM_IDS ro‘yxatida bo‘lsa, tizimdan chiqib qayta kiring."
              : "Davom etish uchun administrator hisobi bilan tizimga kiring."}
          </p>
          {!user && (
            <button
              onClick={() => openLogin()}
              className="mt-6 w-full rounded-xl bg-brand py-3 text-sm font-semibold text-white shadow-md shadow-blue-600/25 hover:bg-brand-dark"
            >
              Tizimga kirish
            </button>
          )}
          <Link
            href="/"
            className="mt-4 inline-block text-sm font-semibold text-brand hover:underline"
          >
            ← Saytga qaytish
          </Link>
        </div>
      </div>
    );
  }

  const select = (id: AdminTab, extra = "") => {
    setMenuOpen(false);
    router.replace(
      id === "dashboard" ? pathname : `${pathname}?tab=${id}${extra}`,
      { scroll: false },
    );
  };
  const current = tabs.find((t) => t.id === tab)!;

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-[72px] shrink-0 items-center justify-between px-6">
        <Brand />
        <button
          onClick={() => setMenuOpen(false)}
          className="grid size-9 place-items-center rounded-lg hover:bg-slate-100 lg:hidden"
          aria-label="Yopish"
        >
          <Close className="size-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-4 py-4">
        {groups.map((g) => (
          <div key={g.title}>
            <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
              {g.title}
            </p>
            <div className="space-y-1">
              {g.tabs.map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                const badge = badges[id];
                return (
                  <button
                    key={id}
                    onClick={() => select(id)}
                    className={`group flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-[15px] font-medium transition ${
                      active
                        ? "bg-brand text-white shadow-lg shadow-blue-600/25"
                        : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    <Icon
                      className={`size-5 ${active ? "" : "text-slate-400 group-hover:text-brand"}`}
                    />
                    <span className="flex-1 text-left">{label}</span>
                    {!!badge && (
                      <span
                        className={`grid min-w-6 place-items-center rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                          active ? "bg-white text-brand" : "bg-brand text-white"
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="shrink-0 p-4">
        <SiteSwitch />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-[280px]">
      {/* Chap menyu: kompyuterda doim ochiq, telefonda tortma */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[280px] border-r border-slate-100 bg-white lg:block">
        {sidebar}
      </aside>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="absolute inset-0 bg-slate-950/40 backdrop-blur-sm"
            onClick={() => setMenuOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-white shadow-2xl animate-[slide-in_.2s_ease-out]">
            {sidebar}
          </aside>
        </div>
      )}

      {/* Yuqori panel */}
      <header className="sticky top-0 z-30 flex h-[72px] items-center gap-3 border-b border-slate-100 bg-white/85 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
        <button
          onClick={() => setMenuOpen(true)}
          className="grid size-10 place-items-center rounded-lg hover:bg-slate-100 lg:hidden"
          aria-label="Menyu"
        >
          <Menu className="size-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-xs text-slate-400">Admin panel</p>
          <p className="truncate font-bold">{current.label}</p>
        </div>
        <Link
          href="/"
          target="_blank"
          className="hidden items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:text-brand hover:ring-brand/40 md:flex"
        >
          Saytni ochish <ArrowRight className="size-4 -rotate-45" />
        </Link>
        <ThemeToggle />
        <UserMenu />
      </header>

      <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto max-w-[1600px]">
          {tab === "dashboard" && (
            <Dashboard
              userName={user.full_name}
              onAddProduct={() => select("mahsulotlar", "&yangi=1")}
              onOpenOrders={() => select("buyurtmalar")}
              onOpenSuggestions={() => select("takliflar")}
            />
          )}
          {tab === "mahsulotlar" && (
            <ProductsAdmin
              startWithNew={params.get("yangi") === "1"}
              onNewHandled={() => select("mahsulotlar")}
            />
          )}
          {tab === "buyurtmalar" && <OrdersAdmin />}
          {tab === "foydalanuvchilar" && <UsersAdmin />}
          {tab === "sovgalar" && <RewardsAdmin />}
          {tab === "takliflar" && <SuggestionsAdmin />}
          {tab === "yangiliklar" && <AnnouncementsAdmin />}
          {tab === "logolar" && <LogosAdmin />}
          {tab === "telegram" && <TelegramAdmin />}
          {tab === "integratsiyalar" && <IntegrationsAdmin />}
        </div>
      </main>
    </div>
  );
}
