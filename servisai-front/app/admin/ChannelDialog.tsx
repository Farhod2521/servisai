"use client";

import { useCallback, useEffect, useState } from "react";
import { useDialog } from "../components/Dialogs";
import { Close, Send } from "../components/icons";
import { api } from "../lib/api";

export type ChannelState = {
  chats: string;
  auto: boolean;
  bot_username: string;
  queue: number;
  sent: number;
  failed: number;
  last_error: string;
};

type ChatCheck = {
  chat: string;
  ok: boolean;
  title: string | null;
  type: string | null;
  status: string | null;
  error: string | null;
};
type Preview = { html: string; buttons: { text: string; url: string }[] };

const TYPE_LABEL: Record<string, string> = {
  supergroup: "Guruh",
  group: "Guruh",
  channel: "Kanal",
};

/** Telegram guruh/kanal e'lonlari: manzil, avto-yuborish, botning huquqlari va e'lon namunasi */
export default function ChannelDialog({
  sampleId,
  onClose,
}: {
  sampleId: string | null;
  onClose: () => void;
}) {
  const { toast } = useDialog();
  const [state, setState] = useState<ChannelState | null>(null);
  const [chats, setChats] = useState("");
  const [checks, setChecks] = useState<ChatCheck[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchChecks = useCallback(() => {
    api<ChatCheck[]>("/admin/channel/check")
      .then(setChecks)
      .catch(() => setChecks([]));
  }, []);
  const runCheck = () => {
    setChecks(null);
    fetchChecks();
  };

  useEffect(() => {
    api<ChannelState>("/admin/channel")
      .then((s) => {
        setState(s);
        setChats(s.chats);
      })
      .catch((e: Error) => toast(e.message, "error"));
    fetchChecks();
  }, [fetchChecks, toast]);

  useEffect(() => {
    if (sampleId)
      api<Preview>(`/admin/channel/preview/${sampleId}`)
        .then(setPreview)
        .catch(() => undefined);
  }, [sampleId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (body: Partial<Pick<ChannelState, "chats" | "auto">>) => {
    setBusy(true);
    try {
      const s = await api<ChannelState>("/admin/channel", {
        method: "PUT",
        json: body,
      });
      setState(s);
      setChats(s.chats);
      if (body.chats !== undefined) {
        toast("Manzil saqlandi");
        runCheck();
      } else
        toast(
          s.auto
            ? "Yangi mahsulotlar avtomatik yuboriladi"
            : "Avto-yuborish o‘chirildi",
          "info",
        );
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const bot = state?.bot_username ? `@${state.bot_username}` : "bot";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl animate-[pop_.22s_ease-out] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
          <span className="grid size-10 place-items-center rounded-2xl bg-sky-500 text-white shadow-md shadow-sky-500/30">
            <Send className="size-5" />
          </span>
          <div className="flex-1">
            <h2 className="text-lg font-extrabold">Telegram guruh e’lonlari</h2>
            <p className="text-xs text-slate-500">
              Mahsulot e’loni + «Sotib olish» tugmasi — bosgan odam {bot} ga
              o‘tib xarid qiladi
            </p>
          </div>
          <button
            onClick={onClose}
            className="grid size-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Yopish"
          >
            <Close className="size-5" />
          </button>
        </div>

        <div className="grid flex-1 gap-6 overflow-y-auto p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-5">
            {/* Manzil */}
            <section>
              <label className="text-sm font-bold">Qayerga yuboriladi</label>
              <p className="mt-0.5 text-xs text-slate-500">
                Guruh yoki kanal username’i (masalan @servisaichat). Bir nechta
                bo‘lsa — vergul bilan.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  value={chats}
                  onChange={(e) => setChats(e.target.value)}
                  placeholder="@servisaichat"
                  className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100"
                />
                <button
                  disabled={busy || chats.trim() === (state?.chats ?? "")}
                  onClick={() => save({ chats })}
                  className="rounded-xl bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand-dark disabled:opacity-40"
                >
                  Saqlash
                </button>
              </div>
            </section>

            {/* Tekshiruv */}
            <section className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-100">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold">Bot holati</h3>
                <button
                  onClick={runCheck}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Qayta tekshirish
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {checks === null && (
                  <p className="text-sm text-slate-400">Tekshirilmoqda…</p>
                )}
                {checks?.length === 0 && (
                  <p className="text-sm text-slate-500">
                    Manzil ko‘rsatilmagan.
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
            </section>

            {/* Avto */}
            <section className="flex items-start gap-4 rounded-2xl p-4 ring-1 ring-slate-100">
              <button
                role="switch"
                aria-checked={!!state?.auto}
                disabled={!state || busy}
                onClick={() => state && save({ auto: !state.auto })}
                className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition ${state?.auto ? "bg-emerald-500" : "bg-slate-300"} disabled:opacity-50`}
              >
                <span
                  className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${state?.auto ? "left-[22px]" : "left-0.5"}`}
                />
              </button>
              <div>
                <h3 className="text-sm font-bold">
                  Yangi mahsulotlarni avtomatik yuborish
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Saytga yangi mahsulot qo‘shilsa (qo‘lda yoki API’dan) — 1
                  daqiqa ichida guruhga «🆕 Yangi mahsulot» e’loni chiqadi.
                  Telegram raqamlar bundan mustasno.
                </p>
              </div>
            </section>

            {/* Statistika */}
            {state && (
              <section className="grid grid-cols-3 gap-3 text-center">
                <Stat
                  label="Navbatda"
                  value={state.queue}
                  tone="text-amber-600"
                />
                <Stat
                  label="Yuborildi"
                  value={state.sent}
                  tone="text-emerald-600"
                />
                <Stat label="Xato" value={state.failed} tone="text-rose-600" />
              </section>
            )}
            {state?.last_error && (
              <p className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs text-rose-700">
                Oxirgi xato: {state.last_error}
              </p>
            )}
            <p className="text-xs text-slate-500">
              💡 Mavjud mahsulotlarni yuborish: jadvalda belgilang →{" "}
              <b>«📢 Guruhga yuborish»</b>. Yoki qatordagi{" "}
              <Send className="inline size-3.5 text-sky-500" /> tugmasi.
              Xabarlar orasida ~4 soniya pauza bo‘ladi (Telegram cheklovi).
            </p>
          </div>

          {/* Namuna */}
          <div>
            <h3 className="mb-2 text-sm font-bold">E’lon namunasi</h3>
            <div className="keep-light rounded-2xl bg-[#c9dcb4] bg-[radial-gradient(circle_at_20%_20%,#d7e6c4_0,transparent_40%),radial-gradient(circle_at_80%_70%,#b9d29f_0,transparent_45%)] p-3">
              {preview ? (
                <div className="max-w-[300px]">
                  <div className="rounded-2xl rounded-bl-md bg-white px-3.5 py-2.5 text-[13.5px] leading-snug text-slate-900 shadow-sm">
                    <div className="mb-1 text-xs font-bold text-sky-600">
                      {bot.replace("@", "")}
                    </div>
                    <div
                      className="whitespace-pre-wrap break-words [&_s]:text-slate-400"
                      dangerouslySetInnerHTML={{ __html: preview.html }}
                    />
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
                  Namuna uchun saytda ko‘rinadigan mahsulot kerak
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="rounded-2xl bg-slate-50 py-3 ring-1 ring-slate-100">
      <div className={`text-xl font-extrabold ${tone}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}
