"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../../components/auth/AuthProvider";
import Confetti from "../../components/Confetti";
import { CartFilled, Clock, Close, Copy, Send, Wallet } from "../../components/icons";
import { formatPrice } from "../catalog-data";
import NumberOrder from "./NumberOrder";
import { api, ApiError, type OrderDetail } from "../../lib/api";
import { tr, trName, trServer } from "../../lib/i18n";

// To‘lov tizimi ulanmaguncha to‘lov operator orqali Telegramda amalga oshiriladi
const SUPPORT_URL = "https://t.me/Servisaiuz";
// Backenddagi MAX_ORDER_QUANTITY bilan bir xil
const MAX_QUANTITY = 100;

export default function BuyButton({
  productId,
  duration,
  price,
  stock,
  deliveryTime,
  needsInput = null,
  fixedQuantity = null,
  liveNumber = false,
}: {
  productId: string;
  duration: number;
  price: number;
  /** null — cheklanmagan */
  stock: number | null;
  deliveryTime: string;
  /** Ta’minotchi mahsuloti: email (emailga taklif) yoki accounts (o‘z akkauntini yangilash) so‘raladi */
  needsInput?: "email" | "accounts" | "username" | null;
  /** Bir martada faqat shuncha dona olinadi */
  fixedQuantity?: number | null;
  /** Telegram raqami: raqam va kod buyurtmadan keyin fonda keladi */
  liveNumber?: boolean;
}) {
  const { user, openLogin, refreshUser } = useAuth();
  const [qtyText, setQtyText] = useState(String(fixedQuantity ?? 1));
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; topUp: boolean } | null>(null);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  // Avtomatik yetkazilgan ma’lumot modal oynasi (yopilgach qayta ochish mumkin)
  const [showDelivery, setShowDelivery] = useState(true);

  const maxQty = Math.min(stock ?? MAX_QUANTITY, MAX_QUANTITY);
  const qty = Number(qtyText) || 0;
  const overStock = stock !== null && qty > stock;
  const tooMany = stock === null && qty > MAX_QUANTITY;
  const qtyProblem = overStock
    ? tr("Bazada faqat {0} ta bor", stock)
    : tooMany
      ? tr("Bir buyurtmada {0} tagacha olish mumkin", MAX_QUANTITY)
      : qty < 1
        ? tr("Sonini kiriting")
        : null;
  const total = price * Math.max(qty, 1);
  const inputRows = input.split("\n").filter((l) => l.trim()).length;
  const inputProblem =
    needsInput === "username"
      ? /^@?[A-Za-z][A-Za-z0-9_]{3,31}$/.test(input.trim())
        ? null
        : tr("Qabul qiluvchining Telegram @username ini kiriting")
      : needsInput === "email"
      ? /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(input.trim())
        ? null
        : tr("Obuna biriktiriladigan email manzilni kiriting")
      : needsInput === "accounts" && inputRows !== qty
        ? tr("{0} ta akkaunt ma’lumotini kiriting (har qatorga bittadan)", qty)
        : null;

  const setQty = (n: number) => {
    setError(null);
    setQtyText(String(Math.max(1, Math.min(n, maxQty))));
  };

  const createOrder = async (quantity: number) => {
    setBusy(true);
    setError(null);
    try {
      setOrder(
        await api<OrderDetail>("/orders", {
          method: "POST",
          json: {
            product_id: productId,
            duration_months: duration,
            quantity,
            customer_input: needsInput === "username" ? input.trim().replace(/^@/, "") : needsInput ? input.trim() : null,
          },
        }),
      );
      refreshUser();
    } catch (e) {
      setError({ text: (e as Error).message, topUp: e instanceof ApiError && e.status === 402 });
    } finally {
      setBusy(false);
    }
  };

  const buy = () => {
    if (qtyProblem) return;
    if (inputProblem) return setError({ text: inputProblem, topUp: false });
    // Kirmagan foydalanuvchi avval tizimga kiradi, so‘ng buyurtma avtomatik yaratiladi
    if (!user) openLogin({ onSuccess: () => createOrder(qty) });
    else createOrder(qty);
  };

  if (order) {
    // Ta’minotchi bera olmadi: buyurtma bekor, pul hisobga qaytarilgan
    if (order.status === "cancelled") {
      return (
        <div className="mt-5 rounded-2xl bg-rose-50 p-4 text-sm text-rose-900 ring-1 ring-rose-100">
          <p className="font-semibold">{tr("😔 Buyurtma {0} bajarilmadi", order.number)}</p>
          <p className="mt-1 text-rose-800/80">{trServer(order.events.at(-1)?.note ?? "") || tr("Mablag‘ hisobingizga qaytarildi.")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => setOrder(null)} className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700">
              {tr("Boshqasini tanlash")}
            </button>
            <a
              href={SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 font-semibold text-rose-700 ring-1 ring-rose-200"
            >
              <Send className="size-4" />{" "}{tr("Operatorga yozish")}
            </a>
          </div>
        </div>
      );
    }

    if (liveNumber) return <NumberOrder order={order} onChange={setOrder} />;

    // Avtomatik mahsulot: buyurtma darhol bajariladi va ma’lumot shu yerda beriladi
    if (order.status === "completed" && order.delivery_info) {
      return (
        <>
          {showDelivery && <DeliveredModal order={order} onClose={() => setShowDelivery(false)} />}
          <div className="mt-5 rounded-2xl bg-gradient-to-br from-emerald-50 to-sky-50 p-4 text-sm ring-1 ring-emerald-100">
            <p className="font-bold text-emerald-900">{tr("🎉 Buyurtma {0} tayyor!", order.number)}</p>
            <p className="mt-1 text-emerald-800/80">{tr("Ma’lumotlar «Buyurtmalarim» bo‘limida va Telegram botda saqlandi.")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => setShowDelivery(true)}
                className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white transition hover:bg-emerald-700"
              >
                {tr("Ma’lumotni ko‘rish")}
              </button>
              <Link href="/profil?tab=buyurtmalar" className="rounded-lg bg-white px-4 py-2 font-semibold text-emerald-700 ring-1 ring-emerald-200">
                {tr("Buyurtmalarim")}
              </Link>
            </div>
          </div>
        </>
      );
    }

    return (
      <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900">
        <p className="font-semibold">
          {tr("✅ Buyurtma {0} qabul qilindi!", order.number)}{order.quantity > 1 && tr(" ({0} ta)", order.quantity)}
        </p>
        <p className="mt-1 text-emerald-800/80">
          {tr("{0} so‘m hisobingizdan yechildi. Tez orada ma’lumotlarni «Buyurtmalarim» bo‘limiga va Telegram bot orqali yuboramiz.", formatPrice(order.price))}
        </p>
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-white/70 px-3 py-2 font-semibold text-emerald-900">
          <Clock className="size-4 shrink-0" />{" "}{tr("Yetkazib berish vaqti: {0}", deliveryTime)}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href="/profil?tab=buyurtmalar"
            className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white transition hover:bg-emerald-700"
          >
            {tr("Buyurtmalarimni ko‘rish")}
          </Link>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 font-semibold text-emerald-700 ring-1 ring-emerald-200"
          >
            <Send className="size-4" />{" "}{tr("Operatorga yozish")}
          </a>
        </div>
      </div>
    );
  }

  const short = user ? total - user.balance : 0;
  const stepBtn =
    "grid size-11 place-items-center text-xl font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent";

  return (
    <>
      {needsInput && (
        <label className="mt-5 block">
          <span className="text-sm font-semibold">
            {needsInput === "username"
              ? tr("Kimga yuboramiz? (Telegram @username)")
              : needsInput === "email"
                ? tr("Obuna biriktiriladigan email")
                : tr("Akkaunt ma’lumoti ({0} ta, har qatorga bittadan)", qty)}
          </span>
          {needsInput === "username" ? (
            <input
              type="text"
              value={input}
              onChange={(e) => {
                setError(null);
                setInput(e.target.value);
              }}
              placeholder="@username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          ) : needsInput === "email" ? (
            <input
              type="email"
              value={input}
              onChange={(e) => {
                setError(null);
                setInput(e.target.value);
              }}
              placeholder="email@gmail.com"
              autoComplete="email"
              className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          ) : (
            <textarea
              value={input}
              onChange={(e) => {
                setError(null);
                setInput(e.target.value);
              }}
              rows={Math.min(Math.max(qty, 2), 6)}
              placeholder="email@gmail.com:parol"
              className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/10"
            />
          )}
          <span className="mt-1 block text-xs text-slate-500">
            {needsInput === "username"
              ? tr("Stars yoki Premium shu akkauntga yuboriladi. O‘zingizga olsangiz — o‘z username’ingizni yozing.")
              : needsInput === "email"
                ? tr("Shu emailga obuna taklifi yuboriladi.")
              : tr("Obuna shu akkaunt(lar)ga faollashtiriladi. Ma’lumotlar faqat xarid uchun ishlatiladi.")}
          </span>
        </label>
      )}

      {/* Soni va jami summa */}
      <div className="mt-5 flex items-end justify-between gap-3">
        {fixedQuantity ? (
          <p className="text-sm text-slate-500">
            {tr("Bir martada")}{" "}<b className="text-slate-800">{tr("{0} ta", fixedQuantity)}</b>
          </p>
        ) : (
        <div>
          <p className="text-sm font-semibold">{tr("Soni")}</p>
          <div className={`mt-1.5 flex w-fit items-center overflow-hidden rounded-xl ring-1 ${qtyProblem && qty > 0 ? "ring-rose-300" : "ring-slate-200"}`}>
            <button type="button" aria-label={tr("Kamaytirish")} onClick={() => setQty(qty - 1)} disabled={qty <= 1} className={stepBtn}>
              −
            </button>
            <input
              value={qtyText}
              onChange={(e) => {
                setError(null);
                setQtyText(e.target.value.replace(/\D/g, "").slice(0, 4));
              }}
              onBlur={() => qty < 1 && setQtyText("1")}
              inputMode="numeric"
              aria-label={tr("Soni")}
              className="h-11 w-14 border-x border-slate-200 text-center font-semibold outline-none"
            />
            <button type="button" aria-label={tr("Ko‘paytirish")} onClick={() => setQty(qty + 1)} disabled={qty >= maxQty} className={stepBtn}>
              +
            </button>
          </div>
        </div>
        )}
        <div className="text-right">
          <p className="text-sm text-slate-500">{qty > 1 ? tr("{0} × {1} so‘m", qty, formatPrice(price)) : tr("Jami")}</p>
          <p className="whitespace-nowrap text-xl font-extrabold sm:text-2xl">{tr("{0} so‘m", formatPrice(total))}</p>
        </div>
      </div>
      {qtyProblem && qty > 0 && (
        <p className="mt-2 rounded-xl bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-600">
          {tr("{0}. Sonini {1} tagacha kamaytiring.", qtyProblem, maxQty)}
        </p>
      )}

      {user && (
        <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-sm">
          <span className="flex items-center gap-2 text-slate-600">
            <Wallet className="size-4 text-brand" />{" "}{tr("Hisobingiz")}
          </span>
          <span className="font-semibold">{tr("{0} so‘m", formatPrice(user.balance))}</span>
        </div>
      )}
      {user && short > 0 && !qtyProblem ? (
        <>
          <p className="mt-3 text-center text-sm text-rose-600">{tr("Hisobingizda yana {0} so‘m yetishmayapti", formatPrice(short))}</p>
          <Link
            href="/profil?tab=hisob"
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-brand-dark"
          >
            <Wallet className="size-4.5" />{" "}{tr("Hisobni to‘ldirish")}
          </Link>
        </>
      ) : (
        <button
          onClick={buy}
          disabled={busy || Boolean(qtyProblem)}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          <CartFilled className="size-4.5" />{" "}
          {busy ? tr("Yuborilmoqda...") : user ? tr("Hisobdan to‘lab sotib olish{0}", qty > 1 ? tr(" ({0} ta)", qty) : "") : tr("Sotib olish")}
        </button>
      )}
      <a
        href={SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:ring-brand"
      >
        <Send className="size-4" />{" "}{tr("Savol bo‘lsa — Telegram")}
      </a>
      {error && (
        <p className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-600">
          {tr(error.text)}{" "}
          {error.topUp && (
            <Link href="/profil?tab=hisob" className="font-semibold underline">
              {tr("Hisobni to‘ldirish")}
            </Link>
          )}
        </p>
      )}
    </>
  );
}

/** Avtomatik yetkazilgan buyurtma: konfetti + nusxalanadigan havola(lar) bilan modal oyna */
function DeliveredModal({ order, onClose }: { order: OrderDetail; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = order.delivery_info ?? "";
  const items = text.split("\n").filter((l) => l.trim());
  const singleUrl = items.length === 1 && /^https?:\/\//.test(items[0].trim()) ? items[0].trim() : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard ruxsat berilmagan — matnni qo‘lda belgilab olish mumkin */
    }
  };

  return (
    <>
      <Confetti />
      <div
        className="fixed inset-0 z-[90] grid place-items-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-sm"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delivered-title"
          className="animate-[pop_.35s_cubic-bezier(.2,.9,.3,1.3)] w-full max-w-md overflow-hidden rounded-[2rem] bg-white shadow-2xl"
        >
          <div className="relative bg-gradient-to-br from-emerald-400 via-teal-400 to-sky-500 px-6 pb-8 pt-7 text-center text-white">
            <button
              aria-label={tr("Yopish")}
              onClick={onClose}
              className="absolute right-4 top-4 grid size-9 place-items-center rounded-full bg-white/20 hover:bg-white/30"
            >
              <Close className="size-5" />
            </button>
            <div className="mx-auto grid size-20 place-items-center rounded-full bg-white/25 text-5xl ring-8 ring-white/10">🎉</div>
            <h2 id="delivered-title" className="mt-4 text-2xl font-extrabold">
              {tr("Tabriklaymiz!")}
            </h2>
            <p className="mt-1 text-white/90">{tr("Buyurtmangiz tayyor")}</p>
          </div>

          <div className="-mt-4 rounded-t-[2rem] bg-white px-6 pb-6 pt-6">
            <p className="flex flex-wrap justify-center gap-x-2 text-center text-sm text-slate-500">
              <span className="font-semibold text-slate-700">{trName(order.product_name)}</span>
              {order.quantity > 1 && <span>× {order.quantity}</span>}
              <span>· {order.number}</span>
              <span>{tr("· {0} so‘m", formatPrice(order.price))}</span>
            </p>

            <label className="mt-5 block">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                {items.length > 1 ? tr("Sizning havolalaringiz ({0} ta)", items.length) : tr("Sizning havolangiz")}
              </span>
              <textarea
                readOnly
                value={text}
                rows={Math.min(6, Math.max(2, items.length))}
                onFocus={(e) => e.currentTarget.select()}
                className="mt-2 w-full resize-none rounded-2xl border-2 border-dashed border-emerald-200 bg-emerald-50/50 px-4 py-3 font-mono text-sm text-slate-800 outline-none focus:border-emerald-400"
              />
            </label>

            <div className={`mt-3 grid gap-2 ${singleUrl ? "grid-cols-2" : ""}`}>
              <button
                onClick={copy}
                className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white shadow-md transition ${
                  copied ? "bg-emerald-600 shadow-emerald-600/25" : "bg-brand shadow-blue-600/25 hover:bg-brand-dark"
                }`}
              >
                <Copy className="size-4" /> {copied ? tr("Nusxalandi ✓") : tr("Nusxalash")}
              </button>
              {singleUrl && (
                <a
                  href={singleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center rounded-xl py-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 transition hover:ring-brand"
                >
                  {tr("Havolani ochish ↗")}
                </a>
              )}
            </div>

            <p className="mt-4 rounded-xl bg-slate-50 px-4 py-3 text-center text-xs leading-relaxed text-slate-500">
              {tr("Bu ma’lumot «Buyurtmalarim» bo‘limida saqlanadi va Telegram botga ham yuborildi.")}
            </p>

            <div className="mt-4 flex gap-2">
              <Link
                href="/profil?tab=buyurtmalar"
                className="flex-1 rounded-xl py-2.5 text-center text-sm font-semibold text-brand ring-1 ring-brand/30 hover:bg-brand-soft"
              >
                {tr("Buyurtmalarim")}
              </Link>
              <button onClick={onClose} className="flex-1 rounded-xl bg-slate-100 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-200">
                {tr("Yopish")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
