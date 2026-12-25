"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock, Copy } from "../../components/icons";
import { api, type OrderDetail } from "../../lib/api";
import { tr, trServer } from "../../lib/i18n";

const POLL_MS = 4000;

/** Telegram raqami buyurtmasi: raqam va kirish kodi kelishi bilan shu yerda ko‘rinadi */
export default function NumberOrder({ order, onChange }: { order: OrderDetail; onChange: (o: OrderDetail) => void }) {
  const waiting = order.status === "paid" || order.status === "processing";

  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    const timer = setInterval(() => {
      api<OrderDetail>(`/orders/${order.id}`)
        .then((o) => alive && onChange(o))
        .catch(() => {}); // tarmoq uzilsa keyingi safar qayta so‘raladi
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [waiting, order.id, onChange]);

  // "Raqam: +880..." / "Kod: 12345" / "2FA parol: ..."
  const rows = (order.delivery_info ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf(": ");
      return i < 0 ? { label: "", value: line } : { label: line.slice(0, i), value: line.slice(i + 2) };
    });
  const done = order.status === "completed";
  const note = trServer(order.events.at(-1)?.note ?? "");

  return (
    <div className="mt-5 rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-900 ring-1 ring-emerald-100" aria-live="polite">
      <p className="font-bold">
        {done ? tr("🎉 Buyurtma {0} tayyor!", order.number) : rows.length ? tr("📱 Raqamingiz tayyor") : tr("⏳ Raqam olinmoqda...")}
      </p>
      {rows.map((r) => (
        <CopyRow key={r.label} {...r} />
      ))}
      {!done && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-white/70 px-3 py-2">
          <Clock className="mt-0.5 size-4 shrink-0 animate-pulse" />
          <span>
            {rows.length ? tr("Raqamni Telegramga kiriting va kod so‘rang. Kod shu yerda chiqadi.") : tr("Odatda 1 daqiqagacha davom etadi.")}
            {note && <span className="mt-1 block text-xs text-emerald-800/70">{note}</span>}
          </span>
        </p>
      )}
      <p className="mt-3 text-xs text-emerald-800/80">
        {tr("Sahifani yopsangiz ham bo‘ladi: hammasi")}{" "}
        <Link href="/profil?tab=buyurtmalar" className="font-semibold underline">
          {tr("Buyurtmalarim")}
        </Link>{" "}
        {tr("bo‘limida saqlanadi.")}
      </p>
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard ruxsati yo‘q — qo‘lda belgilab olish mumkin */
    }
  };
  return (
    <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 ring-1 ring-emerald-100">
      <span className="min-w-0">
        <span className="block text-xs text-slate-500">{label}</span>
        <span className="block break-all font-mono text-base font-bold text-slate-900">{value}</span>
      </span>
      <button onClick={copy} className="flex shrink-0 items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-dark">
        <Copy className="size-3.5" /> {copied ? tr("Nusxalandi ✓") : tr("Nusxalash")}
      </button>
    </div>
  );
}
