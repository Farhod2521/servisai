import type { Metadata } from "next";
import { Suspense } from "react";
import Footer from "../components/Footer";
import SuggestionWidget from "../components/SuggestionWidget";
import Catalog from "./Catalog";

export const metadata: Metadata = {
  title: "Mahsulotlar — servisai.uz",
  description:
    "ChatGPT, Claude, Gemini, CapCut va boshqa premium servislar hamda Fragment bozori: Telegram username, +888 raqam va sovg‘alar.",
};

export default function ProductsPage() {
  return (
    <div className="home flex min-h-screen flex-col">
      {/* Katalog URL parametrlarini (?bolim=fragment) o‘qiydi */}
      <Suspense fallback={<div className="min-h-screen flex-1" />}>
        <Catalog />
      </Suspense>
      <Footer />
      <SuggestionWidget />
    </div>
  );
}
