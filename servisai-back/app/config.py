from functools import cached_property

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _split(value: str) -> list[str]:
    return [v.strip() for v in value.split(",") if v.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://servisai:servisai@localhost:5432/servisai"
    secret_key: str = "change-me"
    access_token_expire_days: int = 30
    cors_origins: str = "http://localhost:3000"
    frontend_url: str = "http://localhost:3000"

    google_client_id: str = ""

    telegram_bot_token: str = ""
    telegram_bot_username: str = ""
    telegram_admin_chat_id: str = ""
    # Telegram orqali kirish havolasi necha soniya amal qiladi
    telegram_login_ttl: int = 300
    # Mahsulot e'lonlari yuboriladigan guruh/kanal(lar): "@servisaichat" yoki "-100…, @kanal".
    # Admin paneldan o'zgartirilsa, o'sha qiymat ishlatiladi
    telegram_post_chats: str = ""
    # Bot menyusidagi «Kanalimiz» tugmasi (bo'sh bo'lsa — chiqmaydi)
    telegram_channel_url: str = "https://t.me/servisai24"

    # Hisobni to‘ldirish: mijoz shu kartaga pul o‘tkazib, chek yuboradi
    payment_card_number: str = ""
    payment_card_holder: str = ""
    topup_min_amount: int = 1000
    topup_max_amount: int = 50_000_000
    media_dir: str = "media"

    # Ta’minotchi (canboso.com) — mahsulotlar shu yerdan olinadi va xarid avtomatik bajariladi.
    # Kalit bo‘sh bo‘lsa — sinxronlash o‘chiq, saytda faqat o‘zimiz qo‘shgan mahsulotlar.
    canboso_api_key: str = ""
    canboso_api_url: str = "https://canboso.com/api/v2/telegram-buyer"
    # 1 USD necha so‘m (0 — Markaziy bank kursi avtomatik olinadi)
    usd_to_uzs: float = 0.0
    # Katalog necha soniyada bir yangilanadi
    supplier_sync_seconds: int = 180

    # Moonum (moonum-tg.com) — Telegram raqamlari. Kalit bo‘sh bo‘lsa — o‘chiq.
    moonum_api_key: str = ""
    moonum_api_url: str = "https://moonum-tg.com/v2/"
    # Kuniga 5000 so‘rov chegarasi bor, shuning uchun katalog siyrakroq yangilanadi
    moonum_sync_seconds: int = 600

    # Fragment (fragment.com) — Telegram Stars va Premium, to'lov TON hamyondan. Bo'sh bo'lsa — o'chiq.
    fragment_api_key: str = ""
    fragment_cookies: str = ""
    fragment_seed: str = ""
    fragment_wallet_version: str = "V5R1"
    fragment_api_provider: str = "tonapi"
    fragment_mnemonic_type: str = ""
    fragment_sync_seconds: int = 300

    admin_emails: str = ""
    admin_telegram_ids: str = ""

    @field_validator("telegram_bot_username")
    @classmethod
    def _strip_at(cls, v: str) -> str:
        return v.strip().lstrip("@")

    @cached_property
    def cors_origin_list(self) -> list[str]:
        return _split(self.cors_origins)

    @cached_property
    def admin_email_list(self) -> set[str]:
        return {e.lower() for e in _split(self.admin_emails)}

    @cached_property
    def admin_telegram_id_list(self) -> set[int]:
        return {int(i) for i in _split(self.admin_telegram_ids)}

    @cached_property
    def admin_chat_ids(self) -> list[str]:
        """Xabar boradigan admin chatlari: TELEGRAM_ADMIN_CHAT_ID (vergul bilan bir nechta) + ADMIN_TELEGRAM_IDS."""
        ids = _split(self.telegram_admin_chat_id) + [str(i) for i in sorted(self.admin_telegram_id_list)]
        return list(dict.fromkeys(ids))


settings = Settings()
