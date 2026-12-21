import type { Metadata } from "next";
import { Suspense } from "react";
import AdminPanel from "./AdminPanel";

export const metadata: Metadata = {
  title: "Admin panel — servisai.uz",
  robots: { index: false, follow: false },
};

// Admin panel o‘z sarlavhasi va chap menyusi bilan butun ekranni egallaydi (saytning umumiy sarlavhasisiz)
export default function AdminPage() {
  return (
    <Suspense fallback={<div className="min-h-screen animate-pulse bg-white" />}>
      <AdminPanel />
    </Suspense>
  );
}
