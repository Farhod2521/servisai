import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import localFont from "next/font/local";
import AuthProvider from "./components/auth/AuthProvider";
import { initScript } from "./lib/init-script";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

// Poppins’da kirill harflari yo‘q: ruscha matn uchun unga yaqin Montserrat (faqat kirill oralig‘i yuklanadi)
const cyrillic = localFont({
  variable: "--font-cyrillic",
  src: [
    { path: "./fonts/montserrat-cyrillic.woff2", weight: "400 900", style: "normal" },
    { path: "./fonts/montserrat-cyrillic-italic.woff2", weight: "800 900", style: "italic" },
  ],
  declarations: [{ prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" }],
  adjustFontFallback: false,
  preload: false,
});

export const metadata: Metadata = {
  title: "servisai.uz — Zamonaviy AI va Premium servislar",
  description:
    "ChatGPT, Claude, Gemini, CapCut, Midjourney va boshqa premium servislarni tez, ishonchli va arzon narxda xarid qiling.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="uz" className={`${poppins.variable} ${cyrillic.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: initScript }} />
      </head>
      <body className="min-h-full flex flex-col">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
