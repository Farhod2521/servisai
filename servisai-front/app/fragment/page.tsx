import type { Metadata } from "next";
import Footer from "../components/Footer";
import FragmentMarket from "./FragmentMarket";

export const metadata: Metadata = {
  title: "Fragment bozori — username, +888 raqam va sovg‘alar | servisai.uz",
  description:
    "Telegram username’lar, anonim +888 raqamlar va kolleksion sovg‘alar — Fragment narxlari so‘mda.",
};

export default function FragmentPage() {
  return (
    <>
      <FragmentMarket />
      <Footer />
    </>
  );
}
