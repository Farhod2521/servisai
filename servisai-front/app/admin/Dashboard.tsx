"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Box, CheckCircle, Clock, Plus, Receipt, Users, Wallet } from "../components/icons";
import { api, formatDate, statusMeta, type AdminOrder, type AdminStats, type DayPoint, type OrderStatus, type TopProduct } from "../lib/api";
import { durationText, formatPrice } from "../mahsulotlar/catalog-data";
import { Card, ErrorText } from "../profil/ui";
import RevenueChart from "./RevenueChart";

type Data = { stats: AdminStats; orders: AdminOrder[]; top: TopProduct[]; charts: DayPoint[] };

export default function Dashboard({
  onAddProduct,
  onOpenOrders,
  onOpenSuggestions,
}: {
  onAddProduct: () => void;
  onOpenOrders: () => void;
  onOpenSuggestions: () => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api<AdminStats>("/admin/stats"),
      api<AdminOrder[]>("/admin/orders?limit=8"),
      api<TopProduct[]>("/admin/top-products"),
      api<DayPoint[]>("/admin/charts?days=14"),
    ])
      .then(([stats, orders, top, charts]) => setData({ stats, orders, top, charts }))
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <ErrorText text={error} />;
  if (!data) {
    return (
      <div className="space-y-4">
        <div className="h-[76px] animate-pulse rounded-3xl bg-white" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-32 animate-pulse rounded-3xl bg-white" />
          ))}
        </div>
      </div>
    );
  }

  const { stats, orders, top, charts } = data;

  // Oxirgi 7 kun tushumi (grafik ma'lumotidan): bugun + oldingi 6 kun
  const revenue7d = charts.slice(-7).reduce((sum, d) => sum + d.revenue, 0);
  const prev7d = charts.slice(-14, -7).reduce((sum, d) => sum + d.revenue, 0);
  const trend = prev7d > 0 ? Math.round(((revenue7d - prev7d) / prev7d) * 100) : revenue7d > 0 ? 100 : 0;

  // Holatlar taqsimoti (faqat ko‘rinadigan, 0 bo‘lsa ham badge qoladi)
  const byStatus = (["pending", "paid", "processing", "completed", "cancelled"] as OrderStatus[])
    .map((s) => ({ status: s, count: orders.filter((o) => o.status === s).length }))
    .filter((x) => x.count > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Boshqaruv paneli</h1>
          <p className="text-sm text-slate-500">Do‘kon holati bir qarashda</p>
        </div>
        <button
          onClick={onAddProduct}
          className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark"
        >
          <Plus className="size-4" /> Mahsulot qo‘shish
        </button>
      </div>

      <SiteSwitch />

      {/* Asosiy ko‘rsatkichlar */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          icon={<Wallet className="size-5" />}
          tone="bg-emerald-50 text-emerald-600"
          label="Jami daromad"
          value={formatPrice(stats.revenue_total)}
          hint={
            <>
              Oxirgi 7 kun: {formatPrice(revenue7d)} so‘m
              <span className={`ml-1.5 font-semibold ${trend >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {trend >= 0 ? "↑" : "↓"} {Math.abs(trend)}%
              </span>
            </>
          }
        />
        <Stat
          icon={<Receipt className="size-5" />}
          tone="bg-sky-50 text-sky-600"
          label="Buyurtmalar"
          value={stats.orders_total}
          hint={`Jarayonda: ${stats.orders_active}`}
        />
        <Stat
          icon={<Users className="size-5" />}
          tone="bg-violet-50 text-violet-600"
          label="Foydalanuvchilar"
          value={stats.users_total}
          hint={`So‘nggi 7 kunda: +${stats.users_new_7d}`}
        />
        <Stat
          icon={<Box className="size-5" />}
          tone="bg-brand-soft text-brand"
          label="Mahsulotlar"
          value={`${stats.products_active} / ${stats.products_total}`}
          hint="Saytda ko‘rinadigan / jami"
        />
      </div>

      {/* Tezgah: grafik + holatlar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card
          title="Sotuvlar (14 kun)"
          action={
            <span className="text-xs text-slate-400">
              Jami: <b className="text-slate-600">{formatPrice(charts.reduce((s, d) => s + d.revenue, 0))} so‘m</b>
            </span>
          }
        >
          <RevenueChart data={charts} />
        </Card>

        <div className="space-y-6">
          <Card title="Buyurtma holatlari">
            {byStatus.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">Hozircha buyurtmalar yo‘q.</p>
            ) : (
              <ul className="space-y-3">
                {byStatus.map(({ status, count }) => {
                  const total = orders.length || 1;
                  const pct = Math.round((count / total) * 100);
                  return (
                    <li key={status} className="flex items-center gap-3">
                      <StatusDot status={status} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2 text-sm">
                          <span className="truncate font-medium">{statusMeta[status].label}</span>
                          <span className="font-semibold">{count}</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div className={`h-full rounded-full ${statusMeta[status].dot}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card title="Juda kerakli">
            <ul className="space-y-3 text-sm">
              <Need
                icon={<Clock className="size-4 text-sky-600" />}
                tone="bg-sky-50"
                label="Yetkazilishini kutmoqda"
                count={stats.orders_active}
                onClick={onOpenOrders}
              />
              <Need
                icon={<CheckCircle className="size-4 text-amber-600" />}
                tone="bg-amber-50"
                label="Taklif javob kutmoqda"
                count={stats.suggestions_new}
                onClick={onOpenSuggestions}
              />
              <li className="flex items-center gap-3 rounded-2xl bg-brand-soft px-4 py-3">
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white/70">
                  <Wallet className="size-4 text-brand" />
                </span>
                <span className="flex-1 font-medium">To‘lovlar tasdiqlash</span>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${stats.topups_pending ? "bg-amber-500 text-white" : "bg-slate-200/60 text-slate-500"}`}>
                  {stats.topups_pending}
                </span>
              </li>
            </ul>
          </Card>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card
          title="So‘nggi buyurtmalar"
          action={
            <button onClick={onOpenOrders} className="text-sm font-semibold text-brand hover:underline">
              Barchasi →
            </button>
          }
        >
          {orders.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Hozircha buyurtmalar yo‘q.</p>
          ) : (
            <div className="-mx-5 overflow-x-auto sm:-mx-6">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-5 py-2 font-semibold sm:px-6">Raqam</th>
                    <th className="px-3 py-2 font-semibold">Mijoz</th>
                    <th className="px-3 py-2 font-semibold">Servis</th>
                    <th className="px-3 py-2 text-right font-semibold">Summa</th>
                    <th className="px-3 py-2 font-semibold">Holat</th>
                    <th className="px-5 py-2 font-semibold sm:px-6">Sana</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="whitespace-nowrap px-5 py-3 font-semibold sm:px-6">{o.number}</td>
                      <td className="max-w-40 truncate px-3 py-3">{o.user_name}</td>
                      <td className="px-3 py-3">
                        {o.product_name}
                        {o.quantity > 1 && <span className="font-semibold"> × {o.quantity}</span>}{" "}
                        <span className="text-slate-400">· {durationText(o.duration_months, o.duration_unit)}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold">{formatPrice(o.price)} so‘m</td>
                      <td className="px-3 py-3">
                        <span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta[o.status].className}`}>
                          {statusMeta[o.status].label}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-500 sm:px-6">{formatDate(o.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Eng ko‘p sotilganlar">
          {top.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Hali sotuvlar yo‘q.</p>
          ) : (
            <ol className="space-y-3">
              {top.map((t, i) => (
                <li key={`${t.product_id}-${t.product_name}`} className="flex items-center gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{t.product_name}</p>
                    <p className="text-xs text-slate-500">{t.orders} ta buyurtma</p>
                  </div>
                  <span className="whitespace-nowrap text-sm font-semibold">{formatPrice(t.revenue)} so‘m</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}

function StatusDot({ status }: { status: OrderStatus }) {
  return <span className={`size-2.5 shrink-0 rounded-full ${statusMeta[status].dot}`} />;
}

function Need({ icon, tone, label, count, onClick }: { icon: ReactNode; tone: string; label: string; count: number; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-slate-100 transition hover:ring-brand/40">
        <span className={`grid size-8 shrink-0 place-items-center rounded-xl ${tone}`}>{icon}</span>
        <span className="flex-1 text-left font-medium">{label}</span>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${count ? "bg-brand text-white" : "bg-slate-200/60 text-slate-500"}`}>{count}</span>
      </button>
    </li>
  );
}

function Stat({ icon, tone, label, value, hint }: { icon: ReactNode; tone: string; label: string; value: ReactNode; hint: ReactNode }) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
      <div className="flex items-center gap-3">
        <span className={`grid size-10 place-items-center rounded-xl ${tone}`}>{icon}</span>
        <span className="text-sm font-medium text-slate-500">{label}</span>
      </div>
      <p className="mt-3 text-2xl font-bold tracking-tight">
        {value} {label === "Jami daromad" && <span className="text-base font-semibold text-slate-400">so‘m</span>}
      </p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

/** Saytni o‘chirish (profilaktika rejimi) / yoqish */
function SiteSwitch() {
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ maintenance: boolean }>("/site/status")
      .then((s) => setOn(!s.maintenance))
      .catch((e: Error) => setError(e.message));
  }, []);

  const toggle = async () => {
    if (on === null) return;
    if (on && !confirm("Saytni o‘chirasizmi? Mehmonlarga faqat «Profilaktika ishlari olib borilmoqda» sahifasi ko‘rinadi.")) return;
    setBusy(true);
    setError(null);
    try {
      const s = await api<{ maintenance: boolean }>("/admin/site/maintenance", { method: "PUT", json: { maintenance: on } });
      setOn(!s.maintenance);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (on === null && !error) return <div className="h-[76px] animate-pulse rounded-3xl bg-white" />;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-4 rounded-3xl p-5 ring-1 ${
        on ? "bg-white ring-slate-100" : "bg-rose-50 ring-rose-200"
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="relative flex size-3">
          {on && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
          <span className={`relative inline-flex size-3 rounded-full ${on ? "bg-emerald-500" : "bg-rose-500"}`} />
        </span>
        <div>
          <p className="font-semibold">Sayt holati: {on ? "Ishlayapti" : "O‘chirilgan (profilaktika)"}</p>
          <p className="text-sm text-slate-500">
            {on
              ? "O‘chirsangiz, mehmonlarga faqat «Profilaktika ishlari olib borilmoqda» sahifasi chiqadi."
              : "Mehmonlar saytni ko‘ra olmaydi, buyurtma qabul qilinmaydi. Siz (admin) saytni ko‘rasiz."}
          </p>
          {error && <p className="mt-1 text-sm text-rose-600">{error}</p>}
        </div>
      </div>
      <button
        onClick={toggle}
        disabled={busy || on === null}
        className={`rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-md transition disabled:opacity-60 ${
          on ? "bg-rose-600 shadow-rose-600/25 hover:bg-rose-700" : "bg-emerald-600 shadow-emerald-600/25 hover:bg-emerald-700"
        }`}
      >
        {busy ? "Kuting…" : on ? "⏻ Saytni o‘chirish" : "⏻ Saytni yoqish"}
      </button>
    </div>
  );
}
