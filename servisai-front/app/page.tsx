import Header from "./components/Header";
import Showroom from "./components/home/Showroom";
import { FragmentStrip, OrderBand, PriceBoard } from "./components/home/HomeSections";
import { Features } from "./components/Sections";
import Testimonials from "./components/Testimonials";
import Faq from "./components/Faq";
import Footer from "./components/Footer";
import AnnouncementPopup from "./components/AnnouncementPopup";

// Bosh sahifa neon uslubda (.home), ranglari yorug‘/qorong‘i mavzuga mos: 3D vitrina, narxlar ombori, Fragment, buyurtma
export default function Home() {
  return (
    <div className="home flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <Showroom />
        <PriceBoard />
        <FragmentStrip />
        <OrderBand />
        <div className="pt-20">
          <Features />
        </div>
        <Testimonials />
        <Faq />
      </main>
      <Footer />
      <AnnouncementPopup />
    </div>
  );
}
