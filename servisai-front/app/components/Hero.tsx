import Image from "next/image";
import heroImage from "@/public/hero-bg.png";
import { ArrowRight, Bolt, Headset, Play, Shield } from "./icons";

export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#eaf0fd]">
      {/* Fon rasmi butun kenglikka: chap tomoni och (matn uchun), o‘ngda noutbuk va AI servislar */}
      <Image
        src={heroImage}
        alt="AI servislar: ChatGPT, Gemini, Claude, Notion, CapCut, Midjourney"
        fill
        preload
        quality={90}
        sizes="100vw"
        className="object-cover object-[72%_center] opacity-40 md:opacity-100 lg:object-[right_25%]"
      />
      {/* Kichik ekranda matn o‘qilishi oson bo‘lsin */}
      <div className="absolute inset-0 bg-gradient-to-r from-white/85 via-white/55 to-white/10 md:from-white/70 md:via-white/20 md:to-transparent lg:from-white/40 lg:via-transparent" />
      {/* Qorong‘i rejimda matn rasm ustida o‘qilishi uchun */}
      <div className="absolute inset-0 hidden bg-gradient-to-r from-[#0b1020] via-[#0b1020]/85 via-45% to-transparent to-75% dark:block" />

      <div className="relative mx-auto flex min-h-[460px] max-w-7xl items-center px-4 py-16 sm:px-6 md:min-h-[520px] lg:min-h-[560px] xl:min-h-[620px] 2xl:min-h-[720px]">
        <div className="max-w-xl">
          <span className="inline-block rounded-full bg-white/80 px-4 py-1.5 text-xs font-semibold text-brand shadow-sm ring-1 ring-blue-100">
            Raqamli servislar bir joyda
          </span>

          <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl lg:text-[56px]">
            Zamonaviy AI va Premium servislar endi{" "}
            <span className="text-brand">O‘zbekistonda</span>
          </h1>

          <p className="mt-5 max-w-md text-base leading-relaxed text-muted">
            ChatGPT, Claude, Gemini, CapCut, Midjourney va yana ko‘plab premium servislarni tez,
            ishonchli va arzon narxda xarid qiling.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <a
              href="#mahsulotlar"
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/30 transition hover:bg-brand-dark"
            >
              Mahsulotlarni ko‘rish <ArrowRight className="size-4" />
            </a>
            <a
              href="#qanday"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-semibold text-brand shadow-sm ring-1 ring-slate-200 transition hover:ring-brand"
            >
              <Play className="size-5" /> Qanday ishlaydi?
            </a>
          </div>

          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-3 text-sm font-medium text-slate-700">
            <li className="flex items-center gap-2">
              <Bolt className="size-4 text-brand" /> Tez faollashtirish
            </li>
            <li className="flex items-center gap-2">
              <Shield className="size-4 text-brand" /> 100% ishonchli
            </li>
            <li className="flex items-center gap-2">
              <Headset className="size-4 text-brand" /> 24/7 qo‘llab-quvvatlash
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
