"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../components/auth/AuthProvider";
import { useDialog } from "../components/Dialogs";
import {
  Bot,
  ChevronDown,
  Close,
  Copy,
  Key,
  Layers,
  Pencil,
  Plug,
  Plus,
  Refresh,
  Send,
  Trash,
  Users,
} from "../components/icons";
import { api } from "../lib/api";

/* ---------- Turlar ---------- */

type Purpose = "posts" | "orders";
type Source = "env" | "panel" | "none";

type AdminRow = {
  telegram_id: number;
  name: string | null;
  username: string | null;
  role: "owner" | "admin";
  source: "env" | "panel";
  added_at: string | null;
  registered: boolean;
  active: boolean;
  support: boolean;
};
type BotRow = {
  name: string | null;
  username: string | null;
  token_masked: string;
  source: Source;
  updated_at: string | null;
  ok: boolean;
  error: string | null;
  broken: boolean;
};
type GroupRow = {
  chat: string;
  title: string | null;
  username: string | null;
  type: string | null;
  members: number | null;
  purposes: Purpose[];
  added_at: string | null;
  ok: boolean;
  status: string | null;
  error: string | null;
};
type KeyRow = {
  key: string;
  label: string;
  hint: string;
  env_name: string;
  masked: string;
  secret: boolean;
  configured: boolean;
  source: Source;
  updated_at: string | null;
  broken: boolean;
  section?: string | null;
  section_enabled?: boolean | null;
  products?: number | null;
};
type Integrations = {
  admins: AdminRow[];
  bot: BotRow;
  groups: GroupRow[];
  keys: KeyRow[];
  other: KeyRow[];
  usd_rate: string;
  fragment_seed: boolean;
  support_username: string;
  support_is_default: boolean;
  restart_note: string | null;
};
type Check = { ok: boolean; text: string };

type Tab = "telegram" | "keys" | "other";
type Modal =
  | { kind: "admin" }
  | { kind: "bot" }
  | { kind: "group" }
  | { kind: "key"; row: KeyRow }
  | { kind: "usd" }
  | null;

const PURPOSES: { id: Purpose; label: string; hint: string }[] = [
  {
    id: "posts",
    label: "📢 E’lonlar",
    hint: "Mahsulot e’lonlari (Telegram guruh bo‘limi)",
  },
  {
    id: "orders",
    label: "🔔 Buyurtmalar",
    hint: "Yangi buyurtma va to‘lov cheklari xabarlari",
  },
];
const TYPE_LABEL: Record<string, string> = {
  supergroup: "Guruh",
  group: "Guruh",
  channel: "Kanal",
};
const RESTARTS_BACKEND = new Set([
  "canboso_api_key",
  "moonum_api_key",
  "fragment_api_key",
  "fragment_cookies",
]);
const KEY_ICON: Record<string, string> = {
  canboso_api_key: "🛍",
  moonum_api_key: "📱",
  fragment_api_key: "⭐️",
  fragment_cookies: "🍪",
  google_client_id: "🔐",
  payment_card_number: "💳",
  payment_card_holder: "👤",
};

const date = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const initials = (name: string | null, fallback: string) =>
  (name || fallback)
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export default function IntegrationsAdmin() {
  const { confirm, toast } = useDialog();
  const { user: me } = useAuth();
  const [data, setData] = useState<Integrations | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("telegram");
  const [modal, setModal] = useState<Modal>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [checks, setChecks] = useState<Record<string, Check | "loading">>({});
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    api<Integrations>("/admin/integrations")
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  /** Amal + yangilangan holat; xato bo‘lsa toast. Xatoni qaytaradi (modal uchun) */
  const run = useCallback(
    async (
      path: string,
      init: { method: string; json?: unknown },
      ok?: string,
    ): Promise<string | null> => {
      try {
        setData(await api<Integrations>(`/admin/integrations${path}`, init));
        if (ok) toast(ok);
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    },
    [toast],
  );

  const refreshAll = async () => {
    setRefreshing(true);
    const err = await run(
      "/refresh",
      { method: "POST" },
      "Ma’lumotlar yangilandi",
    );
    if (err) toast(err, "error");
    setRefreshing(false);
  };

  const checkKey = async (key: string) => {
    setChecks((c) => ({ ...c, [key]: "loading" }));
    try {
      const r = await api<Check>(`/admin/integrations/keys/${key}/check`, {
        method: "POST",
      });
      setChecks((c) => ({ ...c, [key]: r }));
    } catch (e) {
      setChecks((c) => ({
        ...c,
        [key]: { ok: false, text: (e as Error).message },
      }));
    }
  };

  const copy = (text: string) => {
    navigator.clipboard
      .writeText(text)
      .then(() => toast("Nusxa olindi", "info"));
  };

  const removeAdmin = async (a: AdminRow) => {
    if (
      !(await confirm({
        title: "Admin olib tashlansinmi?",
        message: `${a.name ?? a.telegram_id} endi admin panel va bot admin bo‘limiga kira olmaydi.`,
        confirmText: "Ha, olib tashlash",
        tone: "danger",
      }))
    )
      return;
    const err = await run(
      `/admins/${a.telegram_id}`,
      { method: "DELETE" },
      "Admin olib tashlandi",
    );
    if (err) toast(err, "error");
  };

  const setSupport = async (a: AdminRow) => {
    if (a.support) return;
    if (!a.username) {
      toast(
        "Bu adminning Telegram username’i yo‘q — avval Telegram’da username qo‘yib, botga /start bossin",
        "error",
      );
      return;
    }
    const err = await run(
      `/admins/${a.telegram_id}/support`,
      { method: "PUT" },
      `Endi saytdagi «Admin / Yordam» havolasi @${a.username} ga olib boradi`,
    );
    if (err) toast(err, "error");
  };

  const removeGroup = async (g: GroupRow) => {
    if (
      !(await confirm({
        title: "Guruh uzilsinmi?",
        message: `«${g.title ?? g.chat}» ga endi e’lon va xabarlar yuborilmaydi. Bot guruhda qoladi — kerak bo‘lsa uni Telegram’da chiqarib yuboring.`,
        confirmText: "Ha, uzish",
        tone: "danger",
      }))
    )
      return;
    const err = await run(
      `/groups/${encodeURIComponent(g.chat)}`,
      { method: "DELETE" },
      "Guruh uzildi",
    );
    if (err) toast(err, "error");
  };

  const togglePurpose = async (g: GroupRow, p: Purpose) => {
    const purposes = g.purposes.includes(p)
      ? g.purposes.filter((x) => x !== p)
      : [...g.purposes, p];
    const err = await run(`/groups/${encodeURIComponent(g.chat)}`, {
      method: "PATCH",
      json: { purposes },
    });
    if (err) toast(err, "error");
  };

  const SECTION_NAME: Record<string, string> = {
    canboso: "Canboso",
    moonum: "Moonum",
    fragment: "Fragment",
  };
  const toggleSection = async (row: KeyRow) => {
    if (!row.section) return;
    const name = SECTION_NAME[row.section] ?? row.section;
    const on = !row.section_enabled;
    if (
      !on &&
      !(await confirm({
        title: `${name} o‘chirilsinmi?`,
        message: `${name} mahsulotlari (${row.products ?? 0} ta) saytda, botda va guruh e’lonlarida ko‘rinmaydi, xarid qilib bo‘lmaydi. Istalgan vaqtda qayta yoqasiz — mahsulotlar o‘chib ketmaydi.`,
        confirmText: "Ha, o‘chirish",
        tone: "warning",
      }))
    )
      return;
    const err = await run(
      `/sections/${row.section}`,
      { method: "PUT", json: { enabled: on } },
      on
        ? `${name} yoqildi — mahsulotlari saytda va botda ko‘rinadi`
        : `${name} o‘chirildi — mahsulotlari yashirildi`,
    );
    if (err) toast(err, "error");
  };

  const resetKey = async (row: KeyRow) => {
    if (
      !(await confirm({
        title: `${row.label} — .env qiymatiga qaytarilsinmi?`,
        message: `Paneldagi qiymat o‘chiriladi va .env dagi ${row.env_name} ishlatiladi${RESTARTS_BACKEND.has(row.key) ? " (backend ~15 soniyada qayta ishga tushadi)" : ""}.`,
        confirmText: "Ha, qaytarish",
        tone: "warning",
      }))
    )
      return;
    const err = await run(
      `/keys/${row.key}`,
      { method: "DELETE" },
      ".env qiymatiga qaytarildi",
    );
    if (err) toast(err, "error");
  };

  const resetBot = async () => {
    if (
      !(await confirm({
        title: "Bot .env dagi tokenga qaytarilsinmi?",
        message: "Bot ~15 soniyada eski token bilan qayta ishga tushadi.",
        confirmText: "Ha",
        tone: "warning",
      }))
    )
      return;
    const err = await run(
      "/bot",
      { method: "DELETE" },
      "Bot .env tokeniga qaytarildi — ~15 soniyada qayta ishga tushadi",
    );
    if (err) toast(err, "error");
  };

  if (error)
    return (
      <p className="rounded-2xl bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </p>
    );
  if (!data)
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-3xl bg-white ring-1 ring-slate-100" />
        <div className="h-[500px] animate-pulse rounded-3xl bg-white ring-1 ring-slate-100" />
      </div>
    );

  const keysOn = data.keys.filter((k) => k.configured).length;
  const groupsOk = data.groups.filter((g) => g.ok).length;

  return (
    <div className="space-y-5">
      {/* Sarlavha + ko‘rsatkichlar */}
      <div className="flex flex-col gap-4 2xl:flex-row 2xl:items-center">
        <div className="flex flex-1 items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand">
            <Plug className="size-7" />
          </span>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
              Integratsiyalar
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Telegram, API kalitlar va boshqa xizmatlar bilan bog‘lanishni
              boshqaring.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 2xl:w-[860px]">
          <TopStat
            icon={<Send className="size-5" />}
            label="Adminlar"
            value={data.admins.length}
            pill="Faol"
          />
          <TopStat
            icon={<Bot className="size-5" />}
            label="Bot"
            value={data.bot.username ? 1 : 0}
            pill={data.bot.ok ? "Faol" : "Xato"}
            bad={!data.bot.ok}
          />
          <TopStat
            icon={<Users className="size-5" />}
            label="Guruhlar"
            value={data.groups.length}
            pill={
              groupsOk === data.groups.length
                ? "Ulangan"
                : `${data.groups.length - groupsOk} ta muammo`
            }
            bad={groupsOk !== data.groups.length}
          />
          <TopStat
            icon={<Key className="size-5" />}
            label="API kalitlar"
            value={keysOn}
            pill={keysOn ? "Faol" : "Yo‘q"}
            bad={!keysOn}
          />
        </div>
      </div>

      {data.restart_note && (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
          ⚠️ {data.restart_note}
        </p>
      )}

      {/* Bo‘limlar */}
      <div className="flex flex-wrap gap-2">
        <TabButton
          active={tab === "telegram"}
          onClick={() => setTab("telegram")}
          icon={<Send className="size-4" />}
        >
          Telegram
        </TabButton>
        <TabButton
          active={tab === "keys"}
          onClick={() => setTab("keys")}
          icon={<Key className="size-4" />}
        >
          API kalitlar
        </TabButton>
        <TabButton
          active={tab === "other"}
          onClick={() => setTab("other")}
          icon={<Layers className="size-4" />}
        >
          Boshqa integratsiyalar
        </TabButton>
      </div>

      {tab === "telegram" && (
        <Panel
          icon={<Send className="size-5" />}
          title="Telegram integratsiyalari"
          actions={
            <>
              <button
                onClick={refreshAll}
                disabled={refreshing}
                className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:opacity-60"
              >
                <Refresh
                  className={`size-4 ${refreshing ? "animate-spin" : ""}`}
                />{" "}
                Yangilash
              </button>
              <div className="relative">
                <button
                  onClick={() => setMenu((m) => !m)}
                  className="flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark"
                >
                  <Plus className="size-4" /> Yangi ulash{" "}
                  <ChevronDown className="size-4" />
                </button>
                {menu && (
                  <>
                    <div
                      className="fixed inset-0 z-10"
                      onClick={() => setMenu(false)}
                    />
                    <div className="absolute right-0 z-20 mt-2 w-56 overflow-hidden rounded-2xl bg-white p-1.5 shadow-xl ring-1 ring-slate-100">
                      {(
                        [
                          ["admin", "👤 Admin qo‘shish"],
                          ["group", "👥 Guruh qo‘shish"],
                          ["bot", "🤖 Bot tokenini almashtirish"],
                        ] as const
                      ).map(([kind, label]) => (
                        <button
                          key={kind}
                          onClick={() => {
                            setMenu(false);
                            setModal({ kind });
                          }}
                          className="block w-full rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-slate-50"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </>
          }
        >
          {/* Adminlar */}
          <Section
            icon={<Users className="size-5" />}
            title="Telegram adminlari"
            hint={`Admin panel va botdagi admin bo‘limiga kirish huquqi · Saytdagi «Admin» havolasi: @${data.support_username}${data.support_is_default ? " (standart)" : ""}`}
            action={
              <AddButton onClick={() => setModal({ kind: "admin" })}>
                Admin qo‘shish
              </AddButton>
            }
          >
            <Table
              head={[
                "#",
                "Foydalanuvchi",
                "Telegram ID",
                "Username",
                "Rol",
                "Yordam (saytda)",
                "Ulangan sana",
                "Holat",
                "",
              ]}
            >
              {data.admins.map((a, i) => (
                <tr key={a.telegram_id} className="border-t border-slate-100">
                  <Td muted>{i + 1}</Td>
                  <Td>
                    <span className="flex items-center gap-3">
                      <Avatar text={initials(a.name, String(a.telegram_id))} />
                      <span className="font-semibold">
                        {a.name ?? (
                          <span className="text-slate-400">Botga kirmagan</span>
                        )}
                      </span>
                    </span>
                  </Td>
                  <Td>
                    <CopyText text={String(a.telegram_id)} onCopy={copy} />
                  </Td>
                  <Td>
                    {a.username ? (
                      <a
                        href={`https://t.me/${a.username}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand hover:underline"
                      >
                        @{a.username}
                      </a>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </Td>
                  <Td>
                    {a.role === "owner" ? (
                      <Pill tone="violet">👑 Asosiy admin</Pill>
                    ) : (
                      <Pill tone="blue">Admin</Pill>
                    )}
                  </Td>
                  <Td>
                    <button
                      onClick={() => setSupport(a)}
                      title={
                        a.support
                          ? "Sayt pastidagi «Admin» va botdagi «Operator» tugmasi shu adminga olib boradi"
                          : "Bosing — yordam uchun shu admin ko‘rsatiladi"
                      }
                      className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        a.support
                          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                          : "text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`grid size-4 place-items-center rounded-full ring-2 ${a.support ? "bg-emerald-500 ring-emerald-500" : "ring-slate-300"}`}
                      >
                        {a.support && (
                          <span className="size-1.5 rounded-full bg-white" />
                        )}
                      </span>
                      {a.support ? "💬 Yordam uchun" : "Tanlash"}
                    </button>
                  </Td>
                  <Td muted>{date(a.added_at)}</Td>
                  <Td>
                    <Status
                      ok={a.active}
                      text={a.active ? "Faol" : "Bloklangan"}
                    />
                  </Td>
                  <Td right>
                    {me?.telegram_id === a.telegram_id ? (
                      <span
                        title="O‘zingizni o‘chira olmaysiz"
                        className="cursor-help px-2 text-xs text-slate-400"
                      >
                        Siz
                      </span>
                    ) : (
                      <IconBtn
                        label="Adminlikdan olib tashlash"
                        danger
                        onClick={() => removeAdmin(a)}
                      >
                        <Trash className="size-4" />
                      </IconBtn>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Section>

          {/* Bot */}
          <Section
            icon={<Bot className="size-5" />}
            title="Telegram bot"
            hint="Sayt login, xaridlar va e’lonlar shu bot orqali ishlaydi"
            action={
              <AddButton onClick={() => setModal({ kind: "bot" })}>
                Tokenni almashtirish
              </AddButton>
            }
          >
            <Table
              head={[
                "#",
                "Bot nomi",
                "Bot username",
                "Token",
                "Manba",
                "Yangilangan",
                "Holat",
                "",
              ]}
            >
              <tr className="border-t border-slate-100">
                <Td muted>1</Td>
                <Td>
                  <span className="flex items-center gap-3">
                    <span className="grid size-9 place-items-center rounded-full bg-brand text-white">
                      <Bot className="size-4" />
                    </span>
                    <span className="font-semibold">
                      {data.bot.name ?? "—"}
                    </span>
                  </span>
                </Td>
                <Td>
                  {data.bot.username ? (
                    <a
                      href={`https://t.me/${data.bot.username}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand hover:underline"
                    >
                      @{data.bot.username}
                    </a>
                  ) : (
                    "—"
                  )}
                </Td>
                <Td>
                  <code className="rounded-lg bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600">
                    {data.bot.token_masked || "—"}
                  </code>
                </Td>
                <Td>
                  <SourcePill source={data.bot.source} />
                </Td>
                <Td muted>{date(data.bot.updated_at)}</Td>
                <Td>
                  <Status
                    ok={data.bot.ok}
                    text={data.bot.ok ? "Faol" : (data.bot.error ?? "Xato")}
                  />
                </Td>
                <Td right>
                  <span className="flex justify-end gap-1">
                    <IconBtn
                      label="Tokenni almashtirish"
                      onClick={() => setModal({ kind: "bot" })}
                    >
                      <Pencil className="size-4" />
                    </IconBtn>
                    {data.bot.source === "panel" && (
                      <IconBtn
                        label=".env tokeniga qaytarish"
                        onClick={resetBot}
                      >
                        <Refresh className="size-4" />
                      </IconBtn>
                    )}
                  </span>
                </Td>
              </tr>
            </Table>
          </Section>

          {/* Guruhlar */}
          <Section
            icon={<Users className="size-5" />}
            title="Telegram guruhlari"
            hint="Bot ulangan guruh va kanallar — e’lonlar va buyurtma xabarlari uchun"
            action={
              <AddButton onClick={() => setModal({ kind: "group" })}>
                Guruh qo‘shish
              </AddButton>
            }
          >
            <Table
              head={[
                "#",
                "Guruh nomi",
                "Guruh ID",
                "A’zolar",
                "Nima yuboriladi",
                "Ulangan sana",
                "Holat",
                "",
              ]}
            >
              {data.groups.length === 0 && (
                <tr className="border-t border-slate-100">
                  <td
                    colSpan={8}
                    className="py-8 text-center text-sm text-slate-400"
                  >
                    Guruh ulanmagan — «Guruh qo‘shish» ni bosing
                  </td>
                </tr>
              )}
              {data.groups.map((g, i) => (
                <tr key={g.chat} className="border-t border-slate-100">
                  <Td muted>{i + 1}</Td>
                  <Td>
                    <span className="flex items-center gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-sky-100 text-sky-600">
                        <Users className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block font-semibold">
                          {g.title ?? g.chat}
                        </span>
                        <span className="text-xs text-slate-500">
                          {TYPE_LABEL[g.type ?? ""] ?? "—"}
                          {g.username && (
                            <>
                              {" · "}
                              <a
                                href={`https://t.me/${g.username}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-brand hover:underline"
                              >
                                @{g.username}
                              </a>
                            </>
                          )}
                        </span>
                      </span>
                    </span>
                  </Td>
                  <Td>
                    <CopyText text={g.chat} onCopy={copy} />
                  </Td>
                  <Td>
                    <span className="flex items-center gap-1.5 font-semibold">
                      <Users className="size-4 text-slate-400" />
                      {g.members?.toLocaleString("ru-RU") ?? "—"}
                    </span>
                  </Td>
                  <Td>
                    <span className="flex flex-wrap gap-1.5">
                      {PURPOSES.map((p) => {
                        const on = g.purposes.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            title={p.hint}
                            onClick={() => togglePurpose(g, p.id)}
                            className={`rounded-lg px-2 py-1 text-xs font-semibold transition ${on ? "bg-brand-soft text-brand ring-1 ring-brand/30" : "bg-slate-50 text-slate-400 line-through hover:text-slate-600"}`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </span>
                  </Td>
                  <Td muted>{date(g.added_at)}</Td>
                  <Td>
                    <Status
                      ok={g.ok}
                      text={g.ok ? "Ulangan" : (g.error ?? "Xato")}
                    />
                  </Td>
                  <Td right>
                    <span className="flex justify-end gap-1">
                      <IconBtn
                        label="Ma’lumotni yangilash"
                        onClick={refreshAll}
                      >
                        <Refresh
                          className={`size-4 ${refreshing ? "animate-spin" : ""}`}
                        />
                      </IconBtn>
                      <IconBtn
                        label="Uzish"
                        danger
                        onClick={() => removeGroup(g)}
                      >
                        <Trash className="size-4" />
                      </IconBtn>
                    </span>
                  </Td>
                </tr>
              ))}
            </Table>
          </Section>
        </Panel>
      )}

      {tab === "keys" && (
        <Panel
          icon={<Key className="size-5" />}
          title="API kalitlar"
          subtitle="Ta’minotchilar — mahsulotlar va avtomatik xaridlar shular orqali. Kalit almashtirilsa backend ~15 soniyada qayta ishga tushadi."
        >
          <KeyTable
            rows={data.keys}
            checks={checks}
            onEdit={(row) => setModal({ kind: "key", row })}
            onCheck={checkKey}
            onReset={resetKey}
            onToggle={toggleSection}
          />
          <div className="mx-5 mb-5 flex items-start gap-3 rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-600 ring-1 ring-slate-100">
            <span className="text-lg">🔒</span>
            <span>
              <b>Fragment hamyon so‘zlari (FRAGMENT_SEED)</b> —{" "}
              {data.fragment_seed ? "✅ kiritilgan" : "⚪️ kiritilmagan"}.
              Xavfsizlik uchun faqat serverdagi <code>.env</code> da saqlanadi
              va panelda ko‘rsatilmaydi.
            </span>
          </div>
        </Panel>
      )}

      {tab === "other" && (
        <Panel
          icon={<Layers className="size-5" />}
          title="Boshqa integratsiyalar"
          subtitle="Google orqali kirish, to‘lov kartasi va valyuta kursi"
        >
          <KeyTable
            rows={data.other}
            checks={checks}
            onEdit={(row) => setModal({ kind: "key", row })}
            onReset={resetKey}
          />
          <div className="border-t border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center gap-4">
              <span className="grid size-10 place-items-center rounded-xl bg-slate-50 text-xl">
                💵
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  Dollar kursi (1 USD = ? so‘m)
                </div>
                <div className="text-xs text-slate-500">
                  Ta’minotchi narxlari so‘mga shu kurs bilan o‘giriladi. Bo‘sh —
                  Markaziy bank kursi avtomatik.
                </div>
              </div>
              <span className="font-mono text-sm font-semibold">
                {data.usd_rate
                  ? `${Number(data.usd_rate).toLocaleString("ru-RU")} so‘m`
                  : "Avtomatik (MB)"}
              </span>
              <IconBtn
                label="O‘zgartirish"
                onClick={() => setModal({ kind: "usd" })}
              >
                <Pencil className="size-4" />
              </IconBtn>
            </div>
          </div>
        </Panel>
      )}

      {/* Oynalar */}
      {modal?.kind === "admin" && (
        <FormDialog
          title="Admin qo‘shish"
          icon="👤"
          label="Telegram ID yoki @username"
          placeholder="Masalan: 123456789 yoki @username"
          hint="Username bo‘yicha qo‘shish uchun u avval botga /start bosgan bo‘lishi kerak. ID ni @userinfobot dan bilish mumkin."
          submit="Qo‘shish"
          onClose={() => setModal(null)}
          onSubmit={(v) =>
            run(
              "/admins",
              { method: "POST", json: { value: v } },
              "Admin qo‘shildi",
            )
          }
        />
      )}
      {modal?.kind === "bot" && (
        <FormDialog
          title="Bot tokenini almashtirish"
          icon="🤖"
          label="Yangi bot tokeni"
          placeholder="123456789:AA…"
          hint="@BotFather → /mybots → API Token. Token tekshiriladi, so‘ng bot ~15 soniyada yangi token bilan qayta ishga tushadi. Sayt login ham yangi botga o‘tadi."
          submit="Tekshirish va saqlash"
          secret
          onClose={() => setModal(null)}
          onSubmit={(v) =>
            run(
              "/bot",
              { method: "PUT", json: { token: v } },
              "Token saqlandi — bot ~15 soniyada qayta ishga tushadi",
            )
          }
        />
      )}
      {modal?.kind === "group" && (
        <GroupDialog
          bot={data.bot.username}
          onClose={() => setModal(null)}
          onSubmit={(chat, purposes) =>
            run(
              "/groups",
              { method: "POST", json: { chat, purposes } },
              "Guruh ulandi",
            )
          }
        />
      )}
      {modal?.kind === "key" && (
        <FormDialog
          title={modal.row.label}
          icon={KEY_ICON[modal.row.key] ?? "🔑"}
          label={`Yangi qiymat (${modal.row.env_name})`}
          placeholder={
            modal.row.secret ? "Kalitni joylang" : modal.row.masked || "Qiymat"
          }
          initial={modal.row.secret ? "" : modal.row.masked}
          hint={`${modal.row.hint}.${RESTARTS_BACKEND.has(modal.row.key) ? " Saqlangach backend ~15 soniyada qayta ishga tushadi." : ""}${modal.row.secret ? " Qiymat shifrlangan holda saqlanadi." : ""}`}
          multiline={modal.row.key === "fragment_cookies"}
          secret={modal.row.secret && modal.row.key !== "fragment_cookies"}
          submit="Saqlash"
          onClose={() => setModal(null)}
          onSubmit={async (v) => {
            const err = await run(
              `/keys/${modal.row.key}`,
              { method: "PUT", json: { value: v } },
              "Saqlandi",
            );
            if (!err)
              setChecks((c) => {
                const next = { ...c };
                delete next[modal.row.key];
                return next;
              });
            return err;
          }}
        />
      )}
      {modal?.kind === "usd" && (
        <FormDialog
          title="Dollar kursi"
          icon="💵"
          label="1 USD necha so‘m"
          placeholder="Masalan: 12850 (bo‘sh — avtomatik)"
          initial={data.usd_rate}
          hint="Bo‘sh qoldirsangiz — Markaziy bank kursi avtomatik olinadi. Narxlar keyingi sinxronlashda yangilanadi."
          submit="Saqlash"
          allowEmpty
          onClose={() => setModal(null)}
          onSubmit={(v) =>
            run(
              "/usd-rate",
              { method: "PUT", json: { value: v } },
              "Kurs saqlandi",
            )
          }
        />
      )}
    </div>
  );
}

/* ---------- Jadval bo‘laklari ---------- */

function KeyTable({
  rows,
  checks,
  onEdit,
  onCheck,
  onReset,
  onToggle,
}: {
  rows: KeyRow[];
  checks: Record<string, Check | "loading">;
  onEdit: (r: KeyRow) => void;
  onCheck?: (key: string) => void;
  onReset: (r: KeyRow) => void;
  onToggle?: (r: KeyRow) => void;
}) {
  const sections = !!onToggle && rows.some((r) => r.section);
  return (
    <div className="p-5 pt-2">
      <Table
        head={
          sections
            ? [
                "#",
                "Saytda",
                "Xizmat",
                "Qiymat",
                "Manba",
                "Yangilangan",
                "Holat",
                "",
              ]
            : ["#", "Xizmat", "Qiymat", "Manba", "Yangilangan", "Holat", ""]
        }
      >
        {rows.map((r, i) => {
          const c = checks[r.key];
          return (
            <tr
              key={r.key}
              className={`border-t border-slate-100 transition ${sections && r.section && !r.section_enabled ? "bg-slate-50/70 [&>td:not(:nth-child(2))]:opacity-50" : ""}`}
            >
              <Td muted>{i + 1}</Td>
              {sections && (
                <Td>
                  {r.section ? (
                    <span className="flex items-center gap-2">
                      <button
                        role="switch"
                        aria-checked={!!r.section_enabled}
                        aria-label={r.section_enabled ? "O‘chirish" : "Yoqish"}
                        title={
                          r.section_enabled
                            ? "Bosing — mahsulotlari yashiriladi"
                            : "Bosing — mahsulotlari saytda va botda ko‘rinadi"
                        }
                        onClick={() => onToggle?.(r)}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition ${r.section_enabled ? "bg-emerald-500" : "bg-slate-300"}`}
                      >
                        <span
                          className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${r.section_enabled ? "left-[22px]" : "left-0.5"}`}
                        />
                      </button>
                      <span
                        className={`whitespace-nowrap text-xs font-semibold ${r.section_enabled ? "text-emerald-600" : "text-slate-400"}`}
                      >
                        {r.section_enabled ? "Yoqilgan" : "O‘chiq"}
                        <span className="block font-normal text-slate-400">
                          {r.products ?? 0} ta mahsulot
                        </span>
                      </span>
                    </span>
                  ) : null}
                </Td>
              )}
              <Td>
                <span className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-slate-50 text-lg ring-1 ring-slate-100">
                    {KEY_ICON[r.key] ?? "🔑"}
                  </span>
                  <span>
                    <span className="block font-semibold">{r.label}</span>
                    <span className="text-xs text-slate-500">{r.hint}</span>
                  </span>
                </span>
              </Td>
              <Td>
                {r.configured ? (
                  <code className="block max-w-[260px] truncate rounded-lg bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600">
                    {r.masked}
                  </code>
                ) : (
                  <span className="text-slate-400">Kiritilmagan</span>
                )}
              </Td>
              <Td>
                <SourcePill source={r.source} />
              </Td>
              <Td muted>{date(r.updated_at)}</Td>
              <Td>
                {r.broken ? (
                  <Status ok={false} text="Qayta kiriting" />
                ) : c === "loading" ? (
                  <span className="text-xs text-slate-400">
                    Tekshirilmoqda…
                  </span>
                ) : c ? (
                  <Status ok={c.ok} text={c.text} />
                ) : (
                  <Status
                    ok={r.configured}
                    text={r.configured ? "Faol" : "O‘chiq"}
                  />
                )}
              </Td>
              <Td right>
                <span className="flex justify-end gap-1">
                  <IconBtn label="O‘zgartirish" onClick={() => onEdit(r)}>
                    <Pencil className="size-4" />
                  </IconBtn>
                  {onCheck && r.configured && (
                    <IconBtn
                      label="Ulanishni tekshirish"
                      onClick={() => onCheck(r.key)}
                    >
                      <Refresh
                        className={`size-4 ${c === "loading" ? "animate-spin" : ""}`}
                      />
                    </IconBtn>
                  )}
                  {r.source === "panel" && (
                    <IconBtn
                      label=".env qiymatiga qaytarish"
                      danger
                      onClick={() => onReset(r)}
                    >
                      <Trash className="size-4" />
                    </IconBtn>
                  )}
                </span>
              </Td>
            </tr>
          );
        })}
      </Table>
    </div>
  );
}

function TopStat({
  icon,
  label,
  value,
  pill,
  bad,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  pill: string;
  bad?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="truncate text-xs text-slate-500">{label}</div>
        <div className="text-xl font-extrabold leading-tight">{value}</div>
        <span
          className={`mt-0.5 inline-block rounded-md px-1.5 text-[11px] font-semibold ${bad ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}
        >
          {pill}
        </span>
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold transition ${
        active
          ? "bg-brand text-white shadow-md shadow-blue-600/25"
          : "bg-white text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function Panel({
  icon,
  title,
  subtitle,
  actions,
  children,
}: {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-100">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-extrabold">{title}</h2>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      {children}
    </section>
  );
}

function Section({
  icon,
  title,
  hint,
  action,
  children,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-b border-slate-100 p-5 last:border-0">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-slate-50 text-slate-500 ring-1 ring-slate-100">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-bold">{title}</h3>
          <p className="text-xs text-slate-500">{hint}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-100">
      <table className="w-full min-w-[900px] text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
            {head.map((h, i) => (
              <th
                key={i}
                className={`px-3 py-2.5 ${i === head.length - 1 ? "text-right" : ""}`}
              >
                {h || "Amallar"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Td({
  children,
  muted,
  right,
}: {
  children: ReactNode;
  muted?: boolean;
  right?: boolean;
}) {
  return (
    <td
      className={`px-3 py-2.5 align-middle ${muted ? "text-slate-500" : ""} ${right ? "text-right" : ""}`}
    >
      {children}
    </td>
  );
}

function Avatar({ text }: { text: string }) {
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-500 to-indigo-500 text-xs font-bold text-white">
      {text}
    </span>
  );
}

function Pill({
  tone,
  children,
}: {
  tone: "violet" | "blue";
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-block whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-semibold ${tone === "violet" ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`}
    >
      {children}
    </span>
  );
}

function SourcePill({ source }: { source: Source }) {
  if (source === "panel")
    return (
      <span className="rounded-lg bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
        Panel
      </span>
    );
  if (source === "env")
    return (
      <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
        .env
      </span>
    );
  return <span className="text-xs text-slate-400">—</span>;
}

function Status({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span
      className={`flex max-w-[220px] items-center gap-1.5 text-sm font-medium ${ok ? "text-emerald-600" : "text-rose-600"}`}
      title={text}
    >
      <span
        className={`size-2 shrink-0 rounded-full ${ok ? "bg-emerald-500" : "bg-rose-500"}`}
      />
      <span className="truncate">{text}</span>
    </span>
  );
}

function CopyText({
  text,
  onCopy,
}: {
  text: string;
  onCopy: (t: string) => void;
}) {
  return (
    <span className="flex items-center gap-1.5 font-mono text-sm">
      {text}
      <button
        onClick={() => onCopy(text)}
        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        aria-label="Nusxa olish"
      >
        <Copy className="size-3.5" />
      </button>
    </span>
  );
}

function IconBtn({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`grid size-9 place-items-center rounded-lg ring-1 ring-slate-200 transition ${danger ? "text-rose-500 hover:bg-rose-50" : "text-slate-600 hover:bg-slate-50"}`}
    >
      {children}
    </button>
  );
}

function AddButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-brand ring-1 ring-slate-200 transition hover:bg-brand-soft"
    >
      <Plus className="size-4" /> {children}
    </button>
  );
}

/* ---------- Oynalar ---------- */

function Modal({
  title,
  icon,
  onClose,
  children,
}: {
  title: string;
  icon: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-lg animate-[pop_.22s_ease-out] rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-brand-soft text-2xl">
            {icon}
          </span>
          <h2 className="flex-1 text-lg font-extrabold">{title}</h2>
          <button
            onClick={onClose}
            className="grid size-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100"
            aria-label="Yopish"
          >
            <Close className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function FormDialog({
  title,
  icon,
  label,
  placeholder,
  hint,
  submit,
  initial = "",
  multiline,
  secret,
  allowEmpty,
  onClose,
  onSubmit,
}: {
  title: string;
  icon: string;
  label: string;
  placeholder: string;
  hint?: string;
  submit: string;
  initial?: string;
  multiline?: boolean;
  secret?: boolean;
  allowEmpty?: boolean;
  onClose: () => void;
  onSubmit: (value: string) => Promise<string | null>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setErr(null);
    const e = await onSubmit(value.trim());
    setBusy(false);
    if (e) setErr(e);
    else onClose();
  };
  const cls =
    "w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100";
  return (
    <Modal title={title} icon={icon} onClose={onClose}>
      <label className="text-sm font-semibold">{label}</label>
      {multiline ? (
        <textarea
          autoFocus
          rows={6}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className={`${cls} mt-1.5 py-3 font-mono text-xs`}
        />
      ) : (
        <input
          autoFocus
          type={secret ? "password" : "text"}
          autoComplete="off"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) =>
            e.key === "Enter" && (allowEmpty || value.trim()) && !busy && send()
          }
          placeholder={placeholder}
          className={`${cls} mt-1.5 h-12`}
        />
      )}
      {hint && (
        <p className="mt-2 text-xs leading-relaxed text-slate-500">{hint}</p>
      )}
      {err && (
        <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {err}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button
          onClick={onClose}
          className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
        >
          Bekor qilish
        </button>
        <button
          onClick={send}
          disabled={busy || (!allowEmpty && !value.trim())}
          className="rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark disabled:opacity-50"
        >
          {busy ? "Tekshirilmoqda…" : submit}
        </button>
      </div>
    </Modal>
  );
}

function GroupDialog({
  bot,
  onClose,
  onSubmit,
}: {
  bot: string | null;
  onClose: () => void;
  onSubmit: (chat: string, purposes: Purpose[]) => Promise<string | null>;
}) {
  const [chat, setChat] = useState("");
  const [purposes, setPurposes] = useState<Purpose[]>(["posts"]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setErr(null);
    const e = await onSubmit(chat.trim(), purposes);
    setBusy(false);
    if (e) setErr(e);
    else onClose();
  };
  return (
    <Modal title="Guruh qo‘shish" icon="👥" onClose={onClose}>
      <ol className="mb-5 space-y-1.5 rounded-2xl bg-sky-50 p-4 text-sm text-sky-900">
        <li>
          1. Telegram’da guruhga <b>@{bot ?? "bot"}</b> ni a’zo qilib qo‘shing
          va <b>admin</b> qiling.
        </li>
        <li>2. Guruh havolasi, @username yoki ID sini quyida kiriting.</li>
      </ol>
      <label className="text-sm font-semibold">Guruh yoki kanal</label>
      <input
        autoFocus
        value={chat}
        onChange={(e) => setChat(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && chat.trim() && !busy && send()}
        placeholder="https://t.me/servisaichat, @servisaichat yoki -100…"
        className="mt-1.5 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-blue-100"
      />
      <p className="mt-4 text-sm font-semibold">Nima yuboriladi</p>
      <div className="mt-2 grid gap-2">
        {PURPOSES.map((p) => {
          const on = purposes.includes(p.id);
          return (
            <button
              key={p.id}
              onClick={() =>
                setPurposes(
                  on ? purposes.filter((x) => x !== p.id) : [...purposes, p.id],
                )
              }
              className={`flex items-center gap-3 rounded-xl p-3 text-left ring-1 transition ${on ? "bg-brand-soft ring-2 ring-brand" : "ring-slate-200 hover:bg-slate-50"}`}
            >
              <span
                className={`grid size-5 place-items-center rounded-md text-xs font-bold ${on ? "bg-brand text-white" : "bg-slate-100 text-transparent"}`}
              >
                ✓
              </span>
              <span>
                <span className="block text-sm font-semibold">{p.label}</span>
                <span className="text-xs text-slate-500">{p.hint}</span>
              </span>
            </button>
          );
        })}
      </div>
      {err && (
        <p className="mt-3 rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
          {err}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button
          onClick={onClose}
          className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
        >
          Bekor qilish
        </button>
        <button
          onClick={send}
          disabled={busy || !chat.trim()}
          className="rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:bg-brand-dark disabled:opacity-50"
        >
          {busy ? "Tekshirilmoqda…" : "Ulash"}
        </button>
      </div>
    </Modal>
  );
}
