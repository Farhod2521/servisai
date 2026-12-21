"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useDialog } from "../components/Dialogs";
import { Send } from "../components/icons";
import { api } from "../lib/api";

export type ChannelSource = "canboso" | "fragment" | "moonum" | "own";

export type ChannelLog = {
  id: string | null;
  name: string;
  source: string | null;
  at: string;
  ok: boolean;
  error: string | null;
  manual: boolean;
};

export type ChannelState = {
  chats: string;
  auto: boolean;
  bot_username: string;
  queue: number;
  sent: number;
  failed: number;
  last_error: string;
  schedule: boolean;
  interval: number;
  mode: "random" | "sequential";
  sources: ChannelSource[];
  hours: string;
  next_at: string | null;
  in_hours: boolean;
  source_counts: Partial<Record<string, number>>;
  log: ChannelLog[];
};

type ChatCheck = {
  chat: string;
  ok: boolean;
  title: string | null;
  type: string | null;
  status: string | null;
  error: string | null;
};
type Preview = {
  id: string;
  name: string;
  html: string;
  buttons: { text: string; url: string }[];
};
type Update = Partial<
  Pick<
    ChannelState,
    "auto" | "schedule" | "interval" | "mode" | "sources" | "hours"
  >
>;

const INTERVALS = [10, 15, 30, 60, 120, 180, 360, 720];
const SOURCES: {
  id: ChannelSource;
  label: string;
  hint: string;
  icon: string;
}[] = [
  {
    id: "canboso",
    label: "Canboso",
    hint: "AI obunalar, akkauntlar",
    icon: "🤖",
  },
  { id: "fragment", label: "Fragment", hint: "Stars va Premium", icon: "⭐️" },
  { id: "moonum", label: "Moonum", hint: "Telegram raqamlar", icon: "📱" },
  {
    id: "own",
    label: "Qo‘lda qo‘shilgan",
    hint: "O‘zimizning mahsulotlar",
    icon: "🛍",
  },
];
const SOURCE_LABEL: Record<string, string> = {
  canboso: "Canboso",
  fragment: "Fragment",
  moonum: "Moonum",
  own: "Qo‘lda",
};
const TYPE_LABEL: Record<string, string> = {
  supergroup: "Guruh",
  group: "Guruh",
  channel: "Kanal",
};
const HOURS = Array.from({ length: 24 }, (_, i) => i);

const intervalLabel = (m: number) =>
  m < 60
    ? `${m} daqiqa`
    : m % 60 === 0
      ? `${m / 60} soat`
      : `${Math.floor(m / 60)} soat ${m % 60} daq`;
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("uz-UZ", {
    hour: "2-digit",
    minute: "2-digit",
  });
const dayTime = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? `Bugun, ${time(iso)}`
    : `${d.toLocaleDateString("uz-UZ", { day: "2-digit", month: "2-digit" })}, ${time(iso)}`;
};
const fromNow = (iso: string, now: number) => {
  const min = Math.round((new Date(iso).getTime() - now) / 60000);
  if (min <= 0) return "hozir";
  return min < 60
    ? `${min} daqiqadan keyin`
    : `${Math.floor(min / 60)} soat ${min % 60} daqiqadan keyin`;
};

export default function TelegramAdmin() {
  const { toast } = useDialog();
  const [state, setState] = useState<ChannelState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [checks, setChecks] = useState<ChatCheck[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const apply = useCallback((s: ChannelState) => {
    setState(s);
    setNow(Date.now());
  }, []);

  const fetchState = useCallback(() => {
    api<ChannelState>("/admin/channel")
      .then((s) => {
        setState(s);
        setNow(Date.now());
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  const fetchChecks = useCallback(() => {
    api<ChatCheck[]>("/admin/channel/check")
      .then(setChecks)
      .catch(() => setChecks([]));
  }, []);
  const fetchPreview = useCallback(() => {
    api<Preview>("/admin/channel/preview/_next")
      .then(setPreview)
      .catch(() => setPreview(null));
  }, []);

  useEffect(() => {
    api<ChannelState>("/admin/channel")
      .then(apply)
      .catch((e: Error) => setError(e.message));
    fetchChecks();
    fetchPreview();
    const t = setInterval(fetchState, 20000);
    return () => clearInterval(t);
  }, [apply, fetchChecks, fetchPreview, fetchState]);

  const save = async (body: Update, msg?: string) => {
    setBusy(true);
    try {
      apply(
        await api<ChannelState>("/admin/channel", {
          method: "PUT",
          json: body,
        }),
      );
      if (msg) toast(msg, "info");
      if (body.mode || body.sources) fetchPreview();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const postNow = async () => {
    setBusy(true);
    try {
      const s = await api<ChannelState>("/admin/channel/post-next", {
        method: "POST",
      });
      apply(s);
      toast(`«${s.log[0]?.name}» guruhga yuborildi ✈️`);
      fetchPreview();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return (
      <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </p>
    );
  if (!state)
    return (
      <div className="h-96 animate-pulse rounded-3xl bg-white ring-1 ring-slate-100" />
    );

  const bot = state.bot_username ? `@${state.bot_username}` : "bot";
  const [hFrom, hTo] = /^\d{1,2}-\d{1,2}$/.test(state.hours)
    ? state.hours.split("-").map(Number)
    : [null, null];
  const activeHours = hFrom === null ? 24 : (hTo! - hFrom + 24) % 24 || 24;
  const perDay = Math.floor((activeHours * 60) / state.interval);
  const pool = state.sources.reduce(
    (n, s) => n + (state.source_counts[s] ?? 0),
    0,
  );
  const connected = checks?.some((c) => c.ok);
  const toggleSource = (id: ChannelSource) => {
    const next = state.sources.includes(id)
      ? state.sources.filter((s) => s !== id)
      : [...state.sources, id];
    save({ sources: next });
  };

  return (
    <div className="space-y-5">
      {/* Sarlavha */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Telegram guruh
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Guruhga avtomatik mahsulot e’lonlari — har birida «Sotib olish»
            tugmasi ({bot} ga o‘tadi)
          </p>
        </div>
        <button
          onClick={postNow}
          disabled={busy || !state.sources.length}
          className="flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-sky-500/30 transition hover:bg-sky-600 disabled:opacity-50"
        >
          <Send className="size-4" /> Hozir bitta yuborish
        </button>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-5">
          {/* Asosiy kalit */}
          <div
            className={`keep-light relative overflow-hidden rounded-3xl p-6 text-white shadow-lg ${
              state.schedule
                ? "bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 shadow-blue-600/25"
                : "bg-gradient-to-br from-slate-600 to-slate-800"
            }`}
          >
            <div className="pointer-events-none absolute -right-10 -top-10 size-48 rounded-full bg-white/10" />
            <div className="pointer-events-none absolute -bottom-16 right-24 size-40 rounded-full bg-white/5" />
            <div className="relative flex flex-wrap items-center gap-5">
              <span className="grid size-14 place-items-center rounded-2xl bg-white/15 text-3xl">
                {state.schedule ? "📢" : "💤"}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/70">
                  <span
                    className={`size-2 rounded-full ${state.schedule ? "animate-pulse bg-emerald-300" : "bg-white/40"}`}
                  />
                  Avtomatik yuborish
                </div>
                <h2 className="mt-1 text-xl font-extrabold">
                  {state.schedule
                    ? `Yoqilgan — har ${intervalLabel(state.interval)}da bitta e’lon`
                    : "O‘chirilgan"}
                </h2>
                <p className="mt-1 text-sm text-white/80">
                  {state.schedule
                    ? !state.in_hours
                      ? `Hozir ish vaqti emas (${state.hours.replace("-", ":00 – ")}:00). Vaqt kelganda davom etadi.`
                      : state.next_at
                        ? `Keyingi e’lon: ${time(state.next_at)} (${fromNow(state.next_at, now)})`
                        : "Tez orada birinchi e’lon yuboriladi"
                    : "Yoqsangiz, bot guruhga o‘zi mahsulotlarni yuborib turadi"}
                </p>
              </div>
              <button
                role="switch"
                aria-checked={state.schedule}
                disabled={busy}
                onClick={() =>
                  save(
                    { schedule: !state.schedule },
                    state.schedule
                      ? "Avtomatik yuborish o‘chirildi"
                      : "Avtomatik yuborish yoqildi",
                  )
                }
                className={`relative h-9 w-16 shrink-0 rounded-full transition ${state.schedule ? "bg-emerald-400" : "bg-white/25"} disabled:opacity-60`}
              >
                <span
                  className={`absolute top-1 size-7 rounded-full bg-white shadow-md transition-all ${state.schedule ? "left-8" : "left-1"}`}
                />
              </button>
            </div>
            <div className="relative mt-5 grid grid-cols-3 gap-3 text-center">
              <HeroStat label="Kuniga ≈" value={`${perDay} ta`} />
              <HeroStat
                label="Mahsulotlar"
                value={`${pool.toLocaleString("ru-RU")} ta`}
              />
              <HeroStat
                label="Tartib"
                value={
                  state.mode === "random" ? "🎲 Tasodifiy" : "🔢 Ketma-ket"
                }
              />
            </div>
          </div>

          {/* Oraliq */}
          <Card title="Har necha vaqtda" hint="Ikki e’lon orasidagi vaqt">
            <div className="flex flex-wrap gap-2">
              {INTERVALS.map((m) => (
                <Chip
                  key={m}
                  active={state.interval === m}
                  onClick={() => save({ interval: m })}
                >
                  {intervalLabel(m)}
                </Chip>
              ))}
              <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 text-sm text-slate-500 ring-1 ring-slate-200 focus-within:ring-2 focus-within:ring-brand">
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={custom}
                  placeholder={
                    INTERVALS.includes(state.interval)
                      ? "Boshqa"
                      : String(state.interval)
                  }
                  onChange={(e) => setCustom(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === "Enter" && (e.target as HTMLInputElement).blur()
                  }
                  onBlur={() => {
                    const v = Math.round(Number(custom));
                    if (v >= 5 && v <= 1440 && v !== state.interval)
                      save({ interval: v });
                    setCustom("");
                  }}
                  className="h-10 w-20 bg-transparent text-slate-800 outline-none"
                />
                daqiqa
              </label>
            </div>
          </Card>

          {/* Tartib */}
          <Card
            title="Qaysi tartibda"
            hint="Har safar bitta mahsulot yuboriladi"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <ModeCard
                active={state.mode === "random"}
                onClick={() => save({ mode: "random" })}
                icon="🎲"
                title="Tasodifiy"
                text="Har safar boshqa mahsulot. Yaqinda yuborilganlar takrorlanmaydi."
              />
              <ModeCard
                active={state.mode === "sequential"}
                onClick={() => save({ mode: "sequential" })}
                icon="🔢"
                title="Ketma-ket"
                text="Katalog tartibida birma-bir. Oxiriga yetgach — boshidan."
              />
            </div>
          </Card>

          {/* Manbalar */}
          <Card
            title="Qaysi mahsulotlardan"
            hint="Ulangan API’lar — faqat saytda ko‘rinadigan va tugamaganlar"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {SOURCES.map((s) => {
                const on = state.sources.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() => toggleSource(s.id)}
                    disabled={busy}
                    className={`flex items-center gap-3 rounded-2xl p-3.5 text-left ring-1 transition ${on ? "bg-brand-soft ring-2 ring-brand" : "bg-white ring-slate-200 hover:bg-slate-50"}`}
                  >
                    <span className="grid size-11 place-items-center rounded-xl bg-white text-2xl shadow-sm ring-1 ring-slate-100">
                      {s.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold">{s.label}</span>
                      <span className="block text-xs text-slate-500">
                        {s.hint} ·{" "}
                        {(state.source_counts[s.id] ?? 0).toLocaleString(
                          "ru-RU",
                        )}{" "}
                        ta
                      </span>
                    </span>
                    <span
                      className={`grid size-6 place-items-center rounded-lg text-xs font-bold ${on ? "bg-brand text-white" : "bg-slate-100 text-transparent"}`}
                    >
                      ✓
                    </span>
                  </button>
                );
              })}
            </div>
            {!state.sources.length && (
              <p className="mt-3 text-sm text-rose-600">
                Kamida bitta manbani tanlang.
              </p>
            )}
            {state.sources.includes("moonum") && (
              <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
                💡 Raqamlar ko‘p ({state.source_counts.moonum ?? 0} ta) —
                e’lonlarning ko‘pi raqamlar bo‘lib qolishi mumkin.
              </p>
            )}
          </Card>

          {/* Ish vaqti */}
          <Card
            title="Ish vaqti"
            hint="Toshkent vaqti bilan — kechasi odamlarni bezovta qilmaslik uchun"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Chip active={hFrom === null} onClick={() => save({ hours: "" })}>
                Kun bo‘yi (24/7)
              </Chip>
              <Chip
                active={hFrom !== null}
                onClick={() => hFrom === null && save({ hours: "9-23" })}
              >
                Belgilangan soatlarda
              </Chip>
              {hFrom !== null && (
                <div className="flex items-center gap-2 text-sm">
                  <HourSelect
                    value={hFrom}
                    onChange={(v) => save({ hours: `${v}-${hTo}` })}
                  />
                  <span className="text-slate-400">dan</span>
                  <HourSelect
                    value={hTo!}
                    onChange={(v) => save({ hours: `${hFrom}-${v}` })}
                  />
                  <span className="text-slate-400">gacha</span>
                </div>
              )}
            </div>
          </Card>

          {/* Yangi mahsulotlar */}
          <Card title="Yangi mahsulotlar" hint="Jadvaldan tashqari, alohida">
            <div className="flex items-start gap-4">
              <Toggle
                on={state.auto}
                disabled={busy}
                onChange={() =>
                  save(
                    { auto: !state.auto },
                    state.auto
                      ? "Yangi mahsulot e’lonlari o‘chirildi"
                      : "Yangi mahsulotlar darhol yuboriladi",
                  )
                }
              />
              <p className="text-sm text-slate-600">
                Saytga yangi mahsulot qo‘shilsa (qo‘lda yoki API’dan) — 1 daqiqa
                ichida <b>«🆕 Yangi mahsulot!»</b> e’loni chiqadi. Telegram
                raqamlar bundan mustasno.
              </p>
            </div>
          </Card>

          {/* Ulanish */}
          <Card
            title="Qaysi guruhlarga"
            hint="Integratsiyalar → Telegram guruhlari bo‘limida «📢 E’lonlar» belgilangan guruhlar"
            action={
              <Link
                href="/admin?tab=integratsiyalar"
                className="text-xs font-semibold text-brand hover:underline"
              >
                Guruhlarni boshqarish →
              </Link>
            }
          >
            {checks?.length === 0 && (
              <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
                ⚠️ E’lon uchun guruh tanlanmagan — Integratsiyalar bo‘limida
                guruh qo‘shing.
              </p>
            )}
            <div className="mt-3 space-y-2">
              {checks === null && (
                <p className="text-sm text-slate-400">
                  Bot holati tekshirilmoqda…
                </p>
              )}
              {checks?.map((c) => (
                <div
                  key={c.chat}
                  className={`rounded-xl px-3.5 py-3 text-sm ${c.ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}
                >
                  <div className="flex flex-wrap items-center gap-2 font-semibold">
                    {c.ok ? "✅" : "⚠️"} {c.title ?? c.chat}
                    {c.type && (
                      <span className="rounded-md bg-white/70 px-1.5 text-xs font-medium">
                        {TYPE_LABEL[c.type] ?? c.type}
                      </span>
                    )}
                    <span className="text-xs font-normal opacity-70">
                      {c.chat}
                    </span>
                  </div>
                  <p className="mt-1 text-xs">
                    {c.ok
                      ? "Bot bu yerga e’lon yubora oladi."
                      : c.error
                        ? `Topilmadi: ${c.error}. Username to‘g‘riligini tekshiring.`
                        : c.type === "channel"
                          ? `Bot kanalda admin emas. Kanal → Adminlar → ${bot} ni qo‘shing («Xabar joylash» huquqi bilan).`
                          : `Bot guruhda yo‘q. Guruh → A’zo qo‘shish → ${bot} ni qo‘shing (yaxshisi admin qiling).`}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* O‘ng ustun */}
        <div className="space-y-5">
          <Card
            title={
              state.mode === "sequential" ? "Keyingi e’lon" : "E’lon namunasi"
            }
            hint={connected === false ? "⚠️ Bot guruhga ulanmagan" : undefined}
            action={
              state.mode === "random" && (
                <button
                  onClick={fetchPreview}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Boshqasi
                </button>
              )
            }
          >
            <div className="keep-light rounded-2xl bg-[#c9dcb4] bg-[radial-gradient(circle_at_20%_20%,#d7e6c4_0,transparent_40%),radial-gradient(circle_at_80%_70%,#b9d29f_0,transparent_45%)] p-3">
              {preview ? (
                <div className="max-w-[310px]">
                  <div className="rounded-2xl rounded-bl-md bg-white px-3.5 py-2.5 text-[13.5px] leading-snug text-slate-900 shadow-sm">
                    <div className="mb-1 text-xs font-bold text-sky-600">
                      {state.bot_username || "bot"}
                    </div>
                    <div
                      className="whitespace-pre-wrap break-words [&_s]:text-slate-400"
                      dangerouslySetInnerHTML={{ __html: preview.html }}
                    />
                    <div className="mt-1 text-right text-[10px] text-slate-400">
                      {time(new Date().toISOString())}
                    </div>
                  </div>
                  <div className="mt-1 space-y-1">
                    {preview.buttons.map((b) => (
                      <a
                        key={b.url}
                        href={b.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block truncate rounded-xl bg-white/60 px-3 py-2 text-center text-[13px] font-semibold text-slate-800 backdrop-blur hover:bg-white/80"
                      >
                        {b.text} ↗
                      </a>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="p-6 text-center text-sm text-slate-600">
                  Tanlangan manbalarda mahsulot yo‘q
                </p>
              )}
            </div>
          </Card>

          <Card
            title="Yuborilganlar"
            hint={`Bu ishga tushgandan beri: ${state.sent} ta${state.failed ? ` · ${state.failed} ta xato` : ""}`}
          >
            {state.log.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">
                Hali e’lon yuborilmagan
              </p>
            ) : (
              <ul className="-mx-1 max-h-[520px] space-y-1 overflow-y-auto pr-1">
                {state.log.map((e, i) => (
                  <li
                    key={`${e.at}-${i}`}
                    className="flex items-start gap-3 rounded-xl px-2 py-2 hover:bg-slate-50"
                  >
                    <span
                      className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg text-xs ${e.ok ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}
                    >
                      {e.ok ? "✓" : "!"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {e.name}
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        {dayTime(e.at)}
                        {e.source && (
                          <span className="rounded bg-slate-100 px-1.5">
                            {SOURCE_LABEL[e.source] ?? e.source}
                          </span>
                        )}
                        {e.manual && (
                          <span className="rounded bg-sky-50 px-1.5 text-sky-700">
                            qo‘lda
                          </span>
                        )}
                      </span>
                      {e.error && (
                        <span className="mt-0.5 block text-xs text-rose-600">
                          {e.error}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

/* ---------- Kichik bo‘laklar ---------- */

function Card({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/10 px-2 py-3 backdrop-blur">
      <div className="text-xs text-white/70">{label}</div>
      <div className="mt-0.5 truncate text-base font-extrabold">{value}</div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`h-10 rounded-xl px-4 text-sm font-semibold transition ${active ? "bg-brand text-white shadow-md shadow-blue-600/20" : "bg-slate-50 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"}`}
    >
      {children}
    </button>
  );
}

function ModeCard({
  active,
  onClick,
  icon,
  title,
  text,
}: {
  active: boolean;
  onClick: () => void;
  icon: string;
  title: string;
  text: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex gap-3 rounded-2xl p-4 text-left ring-1 transition ${active ? "bg-brand-soft ring-2 ring-brand" : "ring-slate-200 hover:bg-slate-50"}`}
    >
      <span className="text-3xl">{icon}</span>
      <span>
        <span className="flex items-center gap-2 font-bold">
          {title}
          {active && (
            <span className="rounded-md bg-brand px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
              Tanlangan
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-xs text-slate-500">{text}</span>
      </span>
    </button>
  );
}

function Toggle({
  on,
  disabled,
  onChange,
}: {
  on: boolean;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={onChange}
      className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-emerald-500" : "bg-slate-300"} disabled:opacity-50`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`}
      />
    </button>
  );
}

function HourSelect({
  value,
  onChange,
}: {
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold outline-none focus:border-brand"
    >
      {HOURS.map((h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, "0")}:00
        </option>
      ))}
    </select>
  );
}
