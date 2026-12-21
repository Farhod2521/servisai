"""Ta'minotchilar (API'lar). Yangi API qo'shish: shu papkaga modul yozing va PROVIDERS ga qo'shing."""

from dataclasses import dataclass, field


@dataclass
class Product:
    key: str            # "cb:<id>" yoki "mn:<server>:<davlat>"
    provider: str       # "canboso" | "moonum"
    group: str          # brend / server nomi
    icon: str
    title: str
    usd: float
    stock: int | None = None
    description: str = ""
    needs: str | None = None   # "email" | "accounts" — xariddan oldin mijozdan so'raladi
    extra: dict = field(default_factory=dict)


@dataclass
class Purchase:
    kind: str                  # "ok" | "failed" | "unknown"
    delivery: str = ""         # mijozga beriladigan ma'lumot (akkaunt, raqam...)
    ref: str = ""              # ta'minotchidagi buyurtma/raqam ID si
    done: bool = True          # False — ta'minotchi keyinroq bajaradi
    message: str = ""


class ProviderError(Exception):
    pass


PROVIDER_NAMES = {
    "canboso": "🛍 Canboso — obunalar",
    "moonum": "📱 Moonum — Telegram raqamlar",
    "fragment": "⭐️ Fragment — Stars va Premium",
}
