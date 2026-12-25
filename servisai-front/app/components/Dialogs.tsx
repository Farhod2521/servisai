"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tr } from "../lib/i18n";

/* Brauzerning oddiy confirm()/alert() oynalari o‘rniga sayt uslubidagi tasdiqlash oynasi va bildirishnomalar.
   Ishlatish:
     const { confirm, toast } = useDialog();
     if (!(await confirm({ title: "O‘chirilsinmi?", tone: "danger" }))) return;
     toast("Saqlandi");                       */

type Tone = "danger" | "warning" | "primary";

export type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: Tone;
};

type ToastKind = "success" | "error" | "info";
type Toast = { id: number; text: ReactNode; kind: ToastKind };

type DialogApi = {
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  toast: (text: ReactNode, kind?: ToastKind) => void;
};

const DialogContext = createContext<DialogApi | null>(null);

export function useDialog() {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error("useDialog DialogProvider ichida ishlatilishi kerak");
  return ctx;
}

const TONES: Record<Tone, { icon: ReactNode; ring: string; button: string }> = {
  danger: {
    icon: <TrashIcon />,
    ring: "bg-rose-50 text-rose-600 ring-rose-100",
    button: "bg-rose-600 shadow-rose-600/30 hover:bg-rose-700 focus-visible:ring-rose-300",
  },
  warning: {
    icon: <WarnIcon />,
    ring: "bg-amber-50 text-amber-600 ring-amber-100",
    button: "bg-amber-500 shadow-amber-500/30 hover:bg-amber-600 focus-visible:ring-amber-300",
  },
  primary: {
    icon: <QuestionIcon />,
    ring: "bg-brand-soft text-brand ring-brand/10",
    button: "bg-brand shadow-blue-600/30 hover:bg-brand-dark focus-visible:ring-blue-300",
  },
};

export default function DialogProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const confirm = useCallback(
    (o: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })),
    [],
  );

  const toast = useCallback((text: ReactNode, kind: ToastKind = "success") => {
    const id = nextId.current++;
    setToasts((list) => [...list.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3500);
  }, []);

  const close = (value: boolean) => {
    dialog?.resolve(value);
    setDialog(null);
  };

  const value = useMemo(() => ({ confirm, toast }), [confirm, toast]);

  return (
    <DialogContext.Provider value={value}>
      {children}
      {dialog && <ConfirmModal options={dialog} onClose={close} />}

      <div className="pointer-events-none fixed bottom-5 right-5 z-[120] flex w-[calc(100%-2.5rem)] max-w-sm flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-2xl bg-white px-4 py-3.5 text-sm shadow-xl ring-1 ring-slate-100 animate-[toast-in_.3s_ease-out]"
          >
            <span
              className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold text-white ${
                t.kind === "success" ? "bg-emerald-500" : t.kind === "error" ? "bg-rose-500" : "bg-brand"
              }`}
            >
              {t.kind === "success" ? "✓" : t.kind === "error" ? "!" : "i"}
            </span>
            <p className="flex-1 font-medium leading-snug">{tr(t.text)}</p>
            <button
              onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}
              className="text-slate-400 transition hover:text-slate-700"
              aria-label={tr("Yopish")}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </DialogContext.Provider>
  );
}

function ConfirmModal({ options, onClose }: { options: ConfirmOptions; onClose: (v: boolean) => void }) {
  const tone = TONES[options.tone ?? "primary"];
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[110] grid place-items-center bg-slate-950/50 p-4 backdrop-blur-sm animate-[fade-in_.15s_ease-out]"
      onMouseDown={() => onClose(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-100 animate-[pop_.22s_ease-out] sm:p-7"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ring-8 ${tone.ring}`}>{tone.icon}</span>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="confirm-title" className="text-lg font-bold leading-snug">
              {tr(options.title)}
            </h2>
            {options.message && <div className="mt-2 text-sm leading-relaxed text-slate-500">{options.message}</div>}
          </div>
        </div>
        <div className="mt-7 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            onClick={() => onClose(false)}
            className="rounded-xl px-5 py-2.5 text-sm font-semibold text-slate-600 ring-1 ring-slate-200 transition hover:bg-slate-50"
          >
            {options.cancelText ?? tr("Bekor qilish")}
          </button>
          <button
            ref={okRef}
            onClick={() => onClose(true)}
            className={`rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-md outline-none transition focus-visible:ring-4 ${tone.button}`}
          >
            {options.confirmText ?? tr("Tasdiqlash")}
          </button>
        </div>
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
    </svg>
  );
}
function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01" />
    </svg>
  );
}
function QuestionIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" />
    </svg>
  );
}
