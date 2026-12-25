import { ru, serverRu } from "./ru";

// Saytning ikki tili. Matnlar kodda o‘zbekcha yoziladi, ruschasi ru.ts lug‘atidan olinadi:
//   tr("Mahsulotlar")            → "Товары"
//   tr("{0} ta tarif", 5)        → "5 тарифов"  (lug‘atda: "{0} тариф|{0} тарифа|{0} тарифов")
// Lug‘atda yo‘q matn o‘zbekcha qoladi. Admin panel doim o‘zbekcha.

export type Lang = "uz" | "ru";
export const LANG_KEY = "servisai_lang";

let lang: Lang | null = null;
let uzOnly = false;
const listeners = new Set<() => void>();

export function getLang(): Lang {
  if (typeof window === "undefined") return "uz";
  if (lang === null) {
    try {
      lang = localStorage.getItem(LANG_KEY) === "ru" ? "ru" : "uz";
    } catch {
      lang = "uz";
    }
  }
  return lang;
}

export function setLang(next: Lang) {
  lang = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    /* private rejim — faqat shu tashrif uchun */
  }
  listeners.forEach((f) => f());
}

export function subscribeLang(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** Admin sahifasida umumiy komponentlar ham o‘zbekcha chiqadi (LangRoot boshqaradi) */
export function setUzOnly(v: boolean) {
  uzOnly = v;
}

const isRu = () => !uzOnly && getLang() === "ru";

/** Ruscha son shakli: 1 тариф, 2 тарифа, 5 тарифов */
function plural(forms: string, n: number) {
  const f = forms.split("|");
  if (f.length < 3) return f[0];
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? f[2] : b === 1 ? f[0] : b >= 2 && b <= 4 ? f[1] : f[2];
}

function fill(text: string, args: (string | number)[]) {
  return text.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ""));
}

export function tr(text: string, ...args: (string | number)[]): string;
export function tr<T>(text: T): T;
export function tr(text: unknown, ...args: (string | number)[]): unknown {
  if (typeof text !== "string") return text;
  const found = isRu() ? ru[text] : undefined;
  if (found === undefined) return args.length ? fill(text, args) : text;
  const n = Number(String(args[0] ?? "").replace(/\s/g, ""));
  return fill(plural(found, Number.isFinite(n) ? n : 0), args);
}

/* ---------- Serverdan keladigan tayyor matnlar ---------- */

let patterns: [RegExp, string][] | null = null;

/** Backend xabari yoki buyurtma izohi: ichida son/summa bo‘lsa ham taniydi */
export function trServer(text: string): string {
  if (!isRu() || !text) return text;
  if (ru[text] !== undefined) return ru[text];
  patterns ??= Object.entries(serverRu).map(([k, v]): [RegExp, string] => [
    new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "(.+?)")}$`, "s"),
    v,
  ]);
  for (const [rx, v] of patterns) {
    const m = rx.exec(text);
    if (m) return fill(v, m.slice(1).map(trServer));
  }
  return text;
}

/** Ko‘p qatorli tavsif/izoh: har qator alohida taniladi, admin yozgan notanish qator o‘z holicha qoladi */
export const trLines = (text: string) => (isRu() ? text.split("\n").map((l) => trServer(l.trim())).join("\n") : text);

const UNITS: Record<string, string> = {
  soat: "час|часа|часов",
  kun: "день|дня|дней",
  hafta: "неделя|недели|недель",
  oy: "месяц|месяца|месяцев",
  yil: "год|года|лет",
  daq: "мин",
  dona: "шт.",
};
/** (3, "kun") → "3 kun" / "3 дня" */
export const trUnit = (n: number, unit: keyof typeof UNITS & string) => `${n} ${isRu() ? plural(UNITS[unit], n) : unit}`;

// Mahsulot nomidagi o‘zbekcha so‘zlar (backend: supplier/catalog.py va naming.py hosil qiladi)
const NAME_WORDS: [RegExp, string][] = (
  [
    ["email taklif orqali", "приглашение на email"],
    ["o'z emailingizga", "на ваш email"],
    ["akkauntni yangilash", "обновление аккаунта"],
    ["to'liq", "полный"],
    ["mln", "млн"],
    ["kredit", "кредитов"],
    ["kalit", "ключ"],
    ["kod", "код"],
    ["taklif", "приглашение"],
    ["akkaunt", "аккаунт"],
    ["sinov", "пробный"],
    ["qurilma", "устройств"],
    ["shaxsiy", "личный"],
    ["oilaviy", "семейный"],
    ["biznes", "бизнес"],
    ["cheksiz", "безлимит"],
    ["faollashtirish", "активация"],
    ["tarif", "тариф"],
    ["ulashma", "общий доступ"],
    ["umumiy", "общий"],
    ["foydalanuvchi", "пользователей"],
    ["haqiqiy", "оригинал"],
    ["uzaytiriladigan", "с продлением"],
    ["sovg'a", "подарок"],
    ["umrbod", "навсегда"],
    ["obuna", "подписка"],
    ["paket", "пакет"],
    ["yangi", "новый"],
    ["mavjud", "существующий"],
    ["o'zingizning", "ваш"],
    ["jamoa", "команда"],
    ["talabalar", "для студентов"],
    ["ta'lim", "образование"],
    ["darhol", "сразу"],
    ["avto", "авто"],
    ["ball", "баллов"],
    ["so'rov", "запросов"],
    ["generatsiya", "генераций"],
    ["rasm", "изображений"],
    ["video", "видео"],
    ["daqiqa", "минут"],
    ["o'rin", "мест"],
    ["xalqaro", "международный"],
    ["vaucher", "ваучер"],
    ["kupon", "купон"],
    ["kartasiz", "без карты"],
    ["karta", "карта"],
    ["tezkor", "быстрый"],
    ["uzluksiz", "без остановок"],
    ["bepul", "бесплатно"],
    ["tasodifiy", "случайный"],
    ["bonus", "бонус"],
    ["ta", "шт."],
  ] as const
).map(([a, b]) => [new RegExp(`(?<![\\p{L}'’‘])${a.replace(/'/g, "['’‘]")}(?![\\p{L}'’‘])`, "giu"), b]);

const PERIOD = /(\d+(?:[.,-]\d+)*)\s*(soat|kun|hafta|oy|yil)(?:lik)?(?![\p{L}'’‘])/giu;
let regions: Intl.DisplayNames | null = null;

/** Mahsulot nomi: "ChatGPT Plus · 1 oylik" → "ChatGPT Plus · 1 месяц", "🇺🇿 O‘zbekiston (+998)" → "🇺🇿 Узбекистан (+998)" */
export function trName(name: string): string {
  if (!isRu() || !name) return name;
  const flag = /^([\u{1F1E6}-\u{1F1FF}]{2}) .+?( \(\+.+\))?$/u.exec(name);
  if (flag) {
    const code = [...flag[1]].map((c) => String.fromCharCode(c.codePointAt(0)! - 0x1f1e6 + 65)).join("");
    regions ??= new Intl.DisplayNames(["ru"], { type: "region" });
    return `${flag[1]} ${regions.of(code) ?? code}${flag[2] ?? ""}`;
  }
  let out = name.replace(PERIOD, (_, n: string, u: string) => `${n} ${plural(UNITS[u.toLowerCase()], Number(n.split(/[-,.]/).pop()))}`);
  for (const [rx, to] of NAME_WORDS) out = out.replace(rx, to);
  return out;
}
