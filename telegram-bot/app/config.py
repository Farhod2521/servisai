"""Sozlamalar .env faylidan o'qiladi (kalitlar kodga yozilmaydi)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_env(ROOT / ".env")


@dataclass(frozen=True)
class Settings:
    bot_token: str = os.getenv("BOT_TOKEN", "")
    admin_ids: frozenset[int] = field(
        default_factory=lambda: frozenset(int(x) for x in os.getenv("ADMIN_IDS", "").replace(" ", "").split(",") if x)
    )
    canboso_api_key: str = os.getenv("CANBOSO_API_KEY", "")
    canboso_api_url: str = os.getenv("CANBOSO_API_URL", "https://canboso.com/api/v2/telegram-buyer")
    moonum_api_key: str = os.getenv("MOONUM_API_KEY", "")
    moonum_api_url: str = os.getenv("MOONUM_API_URL", "https://moonum-tg.com/v2/")
    fragment_api_key: str = os.getenv("FRAGMENT_API_KEY", "")
    fragment_cookies: str = os.getenv("FRAGMENT_COOKIES", "")
    fragment_seed: str = os.getenv("FRAGMENT_SEED", "")
    fragment_wallet_version: str = os.getenv("FRAGMENT_WALLET_VERSION", "V5R1")
    fragment_api_provider: str = os.getenv("FRAGMENT_API_PROVIDER", "tonapi")
    fragment_mnemonic_type: str = os.getenv("FRAGMENT_MNEMONIC_TYPE", "")
    db_path: Path = ROOT / os.getenv("DB_PATH", "data/bot.db")


settings = Settings()


def is_admin(user_id: int) -> bool:
    return user_id in settings.admin_ids
