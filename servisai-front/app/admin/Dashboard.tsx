"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  Box,
  Calendar,
  CartFilled,
  ChevronDown,
  ChevronRight,
  Lightbulb,
  Plus,
  Shield,
  Sparkles,
  TrendDown,
  TrendUp,
  Users,
  Wallet,
} from "../components/icons";
import { api, formatDate, statusMeta, type AdminOrder, type AdminStats, type DayPoint, type OrderStatus, type TopProduct } from "../lib/api";
import { durationText, formatPrice } from "../mahsulotlar/catalog-data";
import { ErrorText } from "../profil/ui";
import { Donut, METRICS, SalesChart, Sparkline, type Metric } from "./charts";

type Data = { stats: AdminStats; orders: AdminOrder[]; top: TopProduct[]; days: DayPoint[] };

const RANGES = [7, 14, 30] as const;
type Range = (typeof RANGES)[number];

const STATUS_COLORS: Record<OrderStatus, string> = {
  pending: "#f59e0b",
  paid: "#3b82f6",
  processing: "#8b5cf6",
  completed: "#10b981",
  cancelled: "#94a3b8",
};
const STATUS_ORDER: OrderStatus[] = ["pending", "paid", "processing", "completed", "cancelled"];

export default function Dashboard({
  userName,
  onAddProduct,
  onOpenOrders,
  onOpenSuggestions,
}: {
  userName: string;
  onAddProduct: () => void;
  onOpenOrders: () => void;
  onOpenSuggestions: () => void;
}) {
  const [range, setRange] = useState<Range>(14);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Ikki baravar davr olinadi: oxirgi yarmi — joriy, oldingi yarmi — taqqoslash uchun
    Promise.all([
      api<AdminStats>("/admin/stats"),
      api<AdminOrder[]>("/admin/orders?limit=6"),
      api<TopProduct[]>("/admin/top-products"),
      api<DayPoint[]>(`/admin/charts?days=${range * 2}`),
    ])
      .then(([stats, orders, top, days]) => setData({ stats, orders, top, days }))
      .catch((e: Error) => setError(e.message));
  }, [range]);

  if (error) return <ErrorText text={error} />;

  const firstName = userName.split(" ")[0] || "Admin";

  return (
    <div className="space-y-6">
      {/* Sarlavha */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Boshqaruv paneli</h1>
          <p className="text-sm text-slate-500">ServisAI platformasi bo‘yicha umumiy ma’lumotlar</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex items-center">
            <Calendar className="pointer-events-none absolute left-3.5 size-4 text-slate-500" />
            <select
              value={range}
              onChange={(e) => setRange(Number(e.target.value) as Range)}
              className="appearance-none rounded-xl bg-white py-2.5 pl-10 pr-10 text-sm font-medium shadow-sm ring-1 ring-slate-200 outline-none transition hover:ring-brand/40 focus:ring-brand"
            >
              {RANGES.map((r) => (
                <option key={r} value={r}>
                  Oxirgi {r} kun
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 size-4 text-slate-500" />
          </label>
          <button
            onClick={onAddProduct}
            className="flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark"
          >
            <Plus className="size-4" /> Mahsulot qo‘shish
          </button>
        </div>
      </div>

      <Welcome name={firstName} />

      {!data ? <Skeleton /> : <Body data={data} range={range} onOpenOrders={onOpenOrders} onOpenSuggestions={onOpenSuggestions} />}
    </div>
  );
}

function Body({
  data,
  range,
  onOpenOrders,
  onOpenSuggestions,
}: {
  data: Data;
  range: Range;
  onOpenOrders: () => void;
  onOpenSuggestions: () => void;
}) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const { stats, orders, top, days } = data;
  const current = days.slice(-range);
  const previous = days.slice(0, days.length - range);
  const sum = (list: DayPoint[], k: Metric) => list.reduce((s, d) => s + d[k], 0);

  const change = (k: Metric) => {
    const now = sum(current, k);
    const before = sum(previous, k);
    return { now, before, pct: before > 0 ? Math.round(((now - before) / before) * 100) : now > 0 ? 100 : 0 };
  };
  const rev = change("revenue");
  const ord = change("orders");
  const usr = change("users");

  const statusTotal = STATUS_ORDER.reduce((s, k) => s + (stats.orders_by_status[k] ?? 0), 0);

  return (
    <>
      {/* Ko‘rsatkichlar */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={<Wallet className="size-5" />}
          tone="bg-blue-50 text-blue-600"
          label="Jami daromad"
          value={
            <>
              {formatPrice(stats.revenue_total)} <span className="text-base font-semibold">so‘m</span>
            </>
          }
          pct={rev.pct}
          note={`${range} kunda: ${formatPrice(rev.now)} so‘m`}
          spark={<Sparkline values={current.map((d) => d.revenue)} color="#1557ff" />}
        />
        <StatCard
          icon={<CartFilled className="size-5" />}
          tone="bg-emerald-50 text-emerald-600"
          label="Buyurtmalar"
          value={stats.orders_total}
          pct={ord.pct}
          note={`${range} kunda ${ord.now} ta (avval ${ord.before} ta)`}
          spark={<Sparkline values={current.map((d) => d.orders)} color="#10b981" />}
        />
        <StatCard
          icon={<Users className="size-5" />}
          tone="bg-violet-50 text-violet-600"
          label="Foydalanuvchilar"
          value={stats.users_total}
          pct={usr.pct}
          note={`${range} kunda +${usr.now} (avval +${usr.before})`}
          spark={<Sparkline values={current.map((d) => d.users)} color="#8b5cf6" />}
        />
        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
          <div className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-orange-50 text-orange-500">
              <Box className="size-5" />
            </span>
            <span className="text-sm font-medium text-slate-500">Mahsulotlar</span>
          </div>
          <p className="mt-3 text-2xl font-extrabold tracking-tight">
            {stats.products_active} <span className="text-slate-400">/ {stats.products_total}</span>
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-orange-400 to-amber-400"
              style={{ width: `${stats.products_total ? (stats.products_active / stats.products_total) * 100 : 0}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Sotuvda <b className="text-slate-700">{stats.products_active}</b> ta, jami {stats.products_total} ta
          </p>
        </div>
      </div>

      {/* Grafik + holatlar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title={`Statistika (${range} kun)`}
          action={
            <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(Object.keys(METRICS) as Metric[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMetric(m)}
                  className={`rounded-lg px-3 py-1.5 transition ${metric === m ? "bg-brand text-white shadow" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {METRICS[m].label}
                </button>
              ))}
            </div>
          }
        >
          <div className="mb-2 flex items-baseline gap-2">
            <p className="text-2xl font-extrabold">{METRICS[metric].format(sum(current, metric))}</p>
            <Trend pct={change(metric).pct} />
          </div>
          <SalesChart data={current} metric={metric} />
        </Panel>

        <Panel title="Buyurtma holatlari">
          <div className="flex flex-col items-center gap-5 sm:flex-row xl:flex-col">
            <Donut
              total={statusTotal}
              label="jami"
              parts={STATUS_ORDER.map((k) => ({ value: stats.orders_by_status[k] ?? 0, color: STATUS_COLORS[k] }))}
            />
            <ul className="w-full space-y-1">
              {STATUS_ORDER.map((k) => (
                <li key={k} className="flex items-center gap-2.5 border-b border-slate-100 py-2 text-sm last:border-0">
                  <span className="size-2.5 rounded-full" style={{ background: STATUS_COLORS[k] }} />
                  <span className="flex-1 text-slate-600">{statusMeta[k].label}</span>
                  <b>{stats.orders_by_status[k] ?? 0}</b>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      {/* So‘nggi buyurtmalar + kerakli ishlar */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Panel
          title="So‘nggi buyurtmalar"
          action={
            <button onClick={onOpenOrders} className="text-sm font-semibold text-brand hover:underline">
              Barchasini ko‘rish →
            </button>
          }
        >
          {orders.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Hozircha buyurtmalar yo‘q.</p>
          ) : (
            <div className="-mx-5 overflow-x-auto sm:-mx-6">
              <table className="w-full min-w-[540px] text-left text-sm">
                <thead className="text-xs text-slate-400">
                  <tr className="border-b border-slate-100">
                    <th className="px-5 py-2.5 font-medium sm:px-6">Buyurtma</th>
                    <th className="px-3 py-2.5 font-medium">Foydalanuvchi</th>
                    <th className="px-3 py-2.5 font-medium">Summa</th>
                    <th className="px-5 py-2.5 font-medium sm:px-6">Holat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {orders.map((o) => (
                    <tr key={o.id} className="transition hover:bg-slate-50">
                      <td className="px-5 py-3 sm:px-6">
                        <p className="font-semibold">#{o.number}</p>
                        <p className="max-w-44 truncate text-xs text-slate-500">
                          {o.product_name}
                          {o.quantity > 1 && ` × ${o.quantity}`} · {durationText(o.duration_months, o.duration_unit)}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={o.user_name} />
                          <span className="max-w-28 truncate">{o.user_name}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <p className="font-bold">{formatPrice(o.price)} so‘m</p>
                        <p className="text-xs text-slate-400">{formatDate(o.created_at)}</p>
                      </td>
                      <td className="px-5 py-3 sm:px-6">
                        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta[o.status].className}`}>
                          <span className={`size-1.5 rounded-full ${statusMeta[o.status].dot}`} />
                          {statusMeta[o.status].label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="space-y-6">
          <Panel title="Juda kerakli">
            <ul className="space-y-3">
              <Todo icon={<Shield className="size-4" />} tone="bg-blue-50 text-blue-600" label="Yetkazib berishni kuzatish" count={stats.orders_active} onClick={onOpenOrders} />
              <Todo icon={<Lightbulb className="size-4" />} tone="bg-amber-50 text-amber-600" label="Taklif javob kutmoqda" count={stats.suggestions_new} onClick={onOpenSuggestions} />
              <Todo
                icon={<Wallet className="size-4" />}
                tone="bg-violet-50 text-violet-600"
                label="To‘lovlarni tasdiqlash"
                hint="Telegram bot orqali"
                count={stats.topups_pending}
                warn
              />
            </ul>
          </Panel>

          <Panel title="Eng ko‘p sotilganlar">
            {top.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">Hali sotuvlar yo‘q.</p>
            ) : (
              <ol className="space-y-3">
                {top.map((t, i) => (
                  <li key={`${t.product_id}-${t.product_name}`} className="flex items-center gap-3">
                    <span
                      className={`grid size-7 shrink-0 place-items-center rounded-lg text-xs font-bold ${
                        i === 0 ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{t.product_name}</p>
                      <p className="text-xs text-slate-500">{t.orders} ta buyurtma</p>
                    </div>
                    <span className="whitespace-nowrap text-sm font-bold">{formatPrice(t.revenue)} so‘m</span>
                  </li>
                ))}
              </ol>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

/* ---------- Bo‘laklar ---------- */

function Welcome({ name }: { name: string }) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-100 px-6 py-5 ring-1 ring-blue-100">
      <div className="relative z-10 flex items-center gap-4">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#6d5dfc] to-[#1557ff] text-white shadow-lg shadow-blue-600/30">
          <Sparkles className="size-7" />
        </span>
        <div>
          <h2 className="text-xl font-extrabold sm:text-2xl">
            Xush kelibsiz, {name}! <span className="inline-block origin-[70%_70%] animate-[wave_2.4s_ease-in-out_infinite]">👋</span>
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">Bugungi holat va asosiy ko‘rsatkichlar bilan tanishing.</p>
        </div>
      </div>
      <Illustration />
    </div>
  );
}

function Illustration() {
  return (
    <svg viewBox="0 0 260 110" className="pointer-events-none absolute -bottom-2 right-4 hidden h-28 md:block" aria-hidden>
      {/* o‘simlik */}
      <path d="M28 70c-10-18-4-34 6-40-2 14 2 26-6 40z" fill="#22c55e" />
      <path d="M32 70c4-20 16-30 28-30-8 10-14 22-28 30z" fill="#16a34a" />
      <path d="M30 72c-14-8-22-22-20-34 8 8 16 18 20 34z" fill="#4ade80" />
      <path d="M18 72h26l-4 26H22z" fill="#f8fafc" stroke="#e2e8f0" />
      {/* noutbuk */}
      <g transform="rotate(-6 140 60)">
        <rect x="88" y="14" width="104" height="70" rx="6" fill="#1e293b" />
        <rect x="94" y="20" width="92" height="58" rx="3" fill="#1557ff" />
        <rect x="104" y="58" width="10" height="14" rx="1.5" fill="#bfdbfe" />
        <rect x="120" y="48" width="10" height="24" rx="1.5" fill="#dbeafe" />
        <rect x="136" y="38" width="10" height="34" rx="1.5" fill="#bfdbfe" />
        <rect x="152" y="30" width="10" height="42" rx="1.5" fill="#ffffff" />
        <rect x="168" y="42" width="10" height="30" rx="1.5" fill="#dbeafe" />
      </g>
      <path d="M78 96l14-12h104l16 12z" fill="#cbd5e1" />
      <rect x="76" y="96" width="138" height="5" rx="2.5" fill="#94a3b8" />
      {/* piyola */}
      <path d="M222 72h26v16a10 10 0 0 1-10 10h-6a10 10 0 0 1-10-10z" fill="#f8fafc" stroke="#e2e8f0" />
      <path d="M248 76a7 7 0 0 1 0 12" fill="none" stroke="#e2e8f0" strokeWidth="3" />
      <path d="M230 66c0-4 4-4 4-8M238 66c0-4 4-4 4-8" stroke="#cbd5e1" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function Trend({ pct }: { pct: number }) {
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-bold ${up ? "text-emerald-600" : "text-rose-600"}`}>
      {up ? <TrendUp className="size-3.5" /> : <TrendDown className="size-3.5" />}
      {up ? "+" : "−"}
      {Math.abs(pct)}%
    </span>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  pct,
  note,
  spark,
}: {
  icon: ReactNode;
  tone: string;
  label: string;
  value: ReactNode;
  pct: number;
  note: string;
  spark: ReactNode;
}) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-center gap-3">
        <span className={`grid size-11 place-items-center rounded-2xl ${tone}`}>{icon}</span>
        <span className="text-sm font-medium text-slate-500">{label}</span>
      </div>
      <p className="mt-3 whitespace-nowrap text-2xl font-extrabold tracking-tight">{value}</p>
      <div className="mt-1">{spark}</div>
      <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
        <Trend pct={pct} /> {note}
      </p>
    </div>
  );
}

function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function Todo({
  icon,
  tone,
  label,
  hint,
  count,
  warn,
  onClick,
}: {
  icon: ReactNode;
  tone: string;
  label: string;
  hint?: string;
  count: number;
  warn?: boolean;
  onClick?: () => void;
}) {
  const badge = count ? (warn ? "bg-amber-500 text-white" : "bg-brand text-white") : "bg-slate-100 text-slate-400";
  const body = (
    <>
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${tone}`}>{icon}</span>
      <span className="flex-1 text-left">
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-slate-400">{hint}</span>}
      </span>
      <span className={`grid min-w-6 place-items-center rounded-full px-2 py-0.5 text-xs font-bold ${badge}`}>{count}</span>
      {onClick && <ChevronRight className="size-4 text-slate-400" />}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button onClick={onClick} className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 ring-slate-100 transition hover:bg-slate-50 hover:ring-brand/30">
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 ring-slate-100">{body}</div>
      )}
    </li>
  );
}

const AVATAR_TONES = ["bg-blue-100 text-blue-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700", "bg-rose-100 text-rose-700"];

function Avatar({ name }: { name: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?";
  const tone = AVATAR_TONES[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  return <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[11px] font-bold ${tone}`}>{initials}</span>;
}

function Skeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-36 animate-pulse rounded-3xl bg-white" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="h-96 animate-pulse rounded-3xl bg-white" />
        <div className="h-96 animate-pulse rounded-3xl bg-white" />
      </div>
    </div>
  );
}
