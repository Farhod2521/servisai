import { redirect } from "next/navigation";

// Fragment bozori endi Mahsulotlar sahifasidagi alohida bo‘lim (eski havolalar uchun)
export default function FragmentPage() {
  redirect("/mahsulotlar?bolim=fragment");
}
