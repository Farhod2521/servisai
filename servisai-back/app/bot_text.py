"""Bot xabarlarining oxirgi bosqichi: mijoz tiliga o'girish va premium (custom) emojilar.

Matnlar kodda o'zbekcha yoziladi, ruschasi bot_ru.py lug'atidan qatorma-qator olinadi (lug'atda yo'q qator o'zbekcha qoladi).
Bot jarayoni ham (tgbot/outgoing.py), backend xabarlari ham (notify.py) shu yerdan o'tadi.

Premium emoji: Telegram qoidasi (Bot API 9.4) — bot egasida Telegram Premium bo'lsa, bot custom emoji yubora oladi.
Emojilar app_settings dagi «bot:emoji» kalitida: {"canva": {"id": "...", "alt": "🎨"}}; /sozlash va /emoji bilan qo'yiladi.
"""

import json
import logging
import re
import time
from contextvars import ContextVar
from functools import lru_cache

from sqlalchemy import select

from . import app_settings
from .bot_ru import NAME_WORDS, RU, UNITS
from .database import SessionLocal
from .models import BotRelay, User
from .supplier.countries import COUNTRIES_RU

log = logging.getLogger("servisai.bot.text")

LANGS = ("uz", "ru")
# Hozir ishlayotgan handler foydalanuvchisining tili (tugma javoblarida chat_id bo'lmaydi)
current_lang: ContextVar[str] = ContextVar("bot_lang", default="uz")

# ───────────── Til ─────────────

_lang_cache: dict[int, tuple[float, str]] = {}


async def lang_of(chat_id: int | str) -> str:
    """Foydalanuvchi tili; guruh va tanlamaganlar uchun — o'zbekcha."""
    try:
        chat_id = int(chat_id)
    except ValueError:
        return "uz"
    if chat_id <= 0:
        return "uz"
    hit = _lang_cache.get(chat_id)
    if hit and time.monotonic() - hit[0] < 10:
        return hit[1]
    async with SessionLocal() as session:
        lang = await session.scalar(select(User.bot_lang).where(User.telegram_id == chat_id)) or "uz"
    if len(_lang_cache) > 5000:
        _lang_cache.clear()
    _lang_cache[chat_id] = (time.monotonic(), lang)
    return lang


def remember_lang(chat_id: int, lang: str) -> None:
    _lang_cache[chat_id] = (time.monotonic(), lang)


def _norm(text: str) -> str:
    return re.sub(r"[‘’ʻʼ`]", "'", text.replace("&#x27;", "'"))


def plural(forms: str, value: str) -> str:
    """1 тариф, 2 тарифа, 5 тарифов"""
    f = forms.split("|")
    if len(f) < 3:
        return forms
    digits = re.sub(r"<[^>]+>|\D", "", value)
    n = int(digits or 0) % 100
    return f[2] if 10 < n < 20 else f[0] if n % 10 == 1 else f[1] if 2 <= n % 10 <= 4 else f[2]


_EXACT = {_norm(k): v for k, v in RU.items() if "{}" not in k}
_TEMPLATES = sorted(
    ((re.compile("(.+?)".join(re.escape(p) for p in _norm(k).split("{}"))), v) for k, v in RU.items() if "{}" in k),
    key=lambda t: -len(t[0].pattern.replace("(.+?)", "")),
)
_WORDS = [(re.compile(rf"(?<![\w'<&/]){re.escape(a)}(?![\w'>;])", re.I), to) for a, to in NAME_WORDS]
_PERIOD = re.compile(r"(\d+(?:[.,-]\d+)*)\s*(soat|kun|hafta|oy|yil)(?:lik)?(?![\w'])", re.I)
_COUNTRY = re.compile(r"([\U0001F1E6-\U0001F1FF]{2}) [^\d(·—<]+?(?=\s*(?:\(|·|—|<|$))")
_SOM = re.compile(r"(?<=\d) so'm")
_CODE = re.compile(r"<code>.*?</code>", re.S)
_FIELDS = {"Raqam": "Номер", "Kod": "Код", "2FA parol": "Пароль 2FA"}
_FIELD = re.compile(f"^<code>({'|'.join(_FIELDS)}): ")
_WRAP = re.compile(r"(<blockquote[^>]*>)?(.*?)(</blockquote>)?", re.S)


def _country(m: re.Match) -> str:
    code = "".join(chr(ord(c) - 0x1F1E6 + 65) for c in m.group(1))
    return f"{m.group(1)} {COUNTRIES_RU[code]}" if code in COUNTRIES_RU else m.group(0)


def _name(text: str) -> str:
    """Mahsulot nomi: "ChatGPT Plus · 1 oylik" → "ChatGPT Plus · 1 месяц", "🇺🇿 O‘zbekiston" → "🇺🇿 Узбекистан"."""
    text = _COUNTRY.sub(_country, text)
    text = _PERIOD.sub(lambda m: f"{m.group(1)} {plural(UNITS[m.group(2).lower()], re.split('[-,.]', m.group(1))[-1])}", text)
    for rx, to in _WORDS:
        text = rx.sub(to, text)
    return _SOM.sub(" сум", text)


def _is_title(line: str) -> bool:
    """«🤖 ChatGPT Plus · 1 oylik», «🇺🇿 O‘zbekiston (+998)» — belgi va brend nomi bilan boshlangan qator."""
    m = re.match(r"(?:<b>)?[^\w<]+(?:<b>)?(.*)", line)
    return bool(m) and (_COUNTRY.search(line) is not None or m.group(1).startswith(tuple(ICONS)))


@lru_cache(maxsize=4000)
def _line(line: str, short: bool) -> str:
    if not re.search(r"[A-Za-z]", line):
        return line
    if line in _EXACT:
        return _EXACT[line]
    for rx, to in _TEMPLATES:
        m = rx.fullmatch(line)
        if m:
            parts = iter([_line(g, True) for g in m.groups()])
            to = plural(to, m.group(1))
            return re.sub(r"\{\}", lambda _: next(parts, ""), to)
    # Notanish to'liq qator (masalan admin yozgan tavsif) o'zicha qoladi; qisqa bo'lak va mahsulot nomi so'zma-so'z o'giriladi
    return _name(line) if short or _is_title(line) else _SOM.sub(" сум", line)


def translate(text: str | None, lang: str, *, short: bool = False) -> str | None:
    """HTML matn yoki tugma yozuvi (short=True). <code> ichi (login, parol, ID) hech qachon o'zgarmaydi."""
    if lang != "ru" or not text:
        return text
    saved: list[str] = []

    def hide(m: re.Match) -> str:
        # Buyurtma ma'lumotida faqat sarlavha o'giriladi: «Raqam: +998…» → «Номер: +998…»
        saved.append(_FIELD.sub(lambda f: f"<code>{_FIELDS[f.group(1)]}: ", m.group(0)))
        return f"\x00{len(saved) - 1}\x00"

    out = []
    for raw in _CODE.sub(hide, text).split("\n"):
        pre, body, post = _WRAP.fullmatch(raw).groups()
        done = _line(_norm(body), short)
        out.append((pre or "") + (body if done == _norm(body) else done) + (post or ""))
    return re.sub("\x00(\\d+)\x00", lambda m: saved[int(m.group(1))], "\n".join(out))


# ───────────── Premium emojilar ─────────────

# kalit → (oddiy ko'rinishlari, /sozlash dagi nomi). Birinchisi — asosiysi
GENERIC: dict[str, tuple[tuple[str, ...], str]] = {
    "logo": (("✨",), "ServisAI logosi"),
    "salom": (("👋",), "Salomlashish"),
    "olov": (("🔥",), "Olov / aksiya"),
    "katalog": (("🛍",), "Katalog"),
    "narx": (("💰", "💵"), "Narx / balans"),
    "tolov": (("💳",), "To'lov"),
    "savat": (("🛒",), "Savat"),
    "buyurtma": (("📦", "🧾"), "Buyurtma"),
    "tasdiq": (("✅",), "Tasdiq"),
    "bekor": (("❌", "✖️"), "Bekor qilish"),
    "soat": (("⏳",), "Kutish / vaqt"),
    "telefon": (("📞",), "Telefon"),
    "raqam": (("📱",), "Virtual raqam"),
    "savol": (("❓",), "Savol"),
    "admin": (("👨‍💻",), "Admin / operator"),
    "kanal": (("📢",), "Kanal"),
    "sayt": (("🌐",), "Sayt"),
    "til": (("🗣",), "Til"),
    "orqaga": (("⬅️",), "Orqaga"),
    "uy": (("🏠",), "Bosh menyu"),
    "pastga": (("👇",), "Pastga ko'rsatkich"),
    "raketa": (("🚀",), "Raketa / bajarildi"),
    "yulduz": (("⭐️",), "Yulduz / Stars"),
    "premium": (("💎",), "Olmos / Premium"),
    "sovga": (("🎁",), "Sovg'a"),
    "kabinet": (("👤",), "Kabinet"),
    "tezkor": (("⚡",), "Tezkor"),
    "bayram": (("🎉",), "Tabrik"),
}
# «logo» faqat shu so'z oldida ishlatiladi (✨ boshqa joylarda ham uchraydi)
LOGO_WORD = "ServisAI"

# Brend belgilari (sayt brendlari bilan bir xil nomlar)
ICONS = {
    "ChatGPT": "🤖", "Codex": "👨‍💻", "Claude": "🧠", "Gemini": "✨", "Grok": "⚡", "Perplexity": "🔎", "DeepSeek": "🐋",
    "Qwen": "🌀", "Cursor": "🖱", "n8n": "🔗", "Copilot": "🛩", "GitHub Copilot": "🛩", "Lovable": "💜", "Replit": "🧑‍💻",
    "Kling": "🎥", "Higgsfield": "🎬", "Runway": "🎞", "Seedance": "🌱", "Google VEO": "📽", "OpenArt": "🖼",
    "Freepik": "🖼", "Midjourney": "🖼", "Leonardo AI": "🖼", "ElevenLabs": "🎙", "Suno": "🎵", "MiniMax": "🎧",
    "CapCut": "✂️", "Canva": "🎨", "Adobe": "🅰️", "Figma": "🎯", "Gamma": "📑", "Notion": "📝",
    "Microsoft 365": "📊", "Windows": "🪟", "Zoom": "📹", "Duolingo": "🦉", "Kaspersky": "🛡", "Netflix": "🎬",
    "Autodesk": "📐", "Spotify": "🎧", "YouTube": "▶️", "VPN": "🛡", "JetBrains": "🧩", "Picsart": "🪄",
    "HeyGen": "🧑‍💼", "Flow": "🌊", "Antigravity": "🪐",
    "Telegram Stars": "⭐️", "Telegram Premium": "💎",
}
DEFAULT_ICON = "✨"


def brand_key(brand: str) -> str:
    return re.sub(r"[^a-z0-9]", "", brand.lower())


# Uzun nom birinchi: «GitHub Copilot» «Copilot» dan oldin tekshiriladi
BRANDS = {brand_key(n): n for n in sorted(ICONS, key=len, reverse=True) if not n.startswith("Telegram")}


def plain_of(key: str) -> str:
    return GENERIC[key][0][0] if key in GENERIC else ICONS.get(BRANDS.get(key, ""), DEFAULT_ICON)


def title_of(key: str) -> str:
    return GENERIC[key][1] if key in GENERIC else BRANDS.get(key, key)


_health = {"fails": 0, "off_until": 0.0}


async def emoji_ids() -> dict[str, dict]:
    try:
        data = json.loads(await app_settings.get("bot:emoji", "{}") or "{}")
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


async def save_emoji(items: dict[str, dict]) -> None:
    await app_settings.put("bot:emoji", json.dumps(items, ensure_ascii=False))
    premium_reset()


def premium_reset() -> None:
    _health.update(fails=0, off_until=0.0)


def premium_ok() -> bool:
    return time.monotonic() >= _health["off_until"]


def premium_failed(reason: str) -> None:
    """Xabar faqat oddiy emoji bilan o'tdi. Uch marta ketma-ket — bir soat urinilmaydi."""
    _health["fails"] += 1
    log.warning("Premium emoji rad etildi: %s", reason)
    if _health["fails"] >= 3:
        _health.update(fails=0, off_until=time.monotonic() + 3600)


def _bare(ch: str) -> str:
    return ch.replace("\ufe0f", "")


_PLAIN_KEY = {_bare(ch): key for key, (chars, _) in GENERIC.items() if key != "logo" for ch in chars}
_ALL = sorted({*_PLAIN_KEY, _bare(DEFAULT_ICON), *map(_bare, ICONS.values())}, key=len, reverse=True)
_EMOJI = "(?<!\u200d)(?:" + "|".join(map(re.escape, _ALL)) + ")\ufe0f?(?!\u200d)"
_TOKEN = re.compile(f"<[^>]+>|{_EMOJI}")
_LEAD = re.compile(f"({_EMOJI})\\s*(?=\\S)")


def _pick(emoji: str, after: str, ids: dict[str, dict]) -> dict | None:
    """Belgidan keyin brend nomi kelsa — brendniki, bo'lmasa umumiy belgi."""
    if after.startswith(LOGO_WORD) and "logo" in ids:
        return ids["logo"]
    for key, name in BRANDS.items():
        if after.startswith(name) and not after[len(name) : len(name) + 1].isalnum():
            return ids.get(key)
    return ids.get(_PLAIN_KEY.get(_bare(emoji), ""))


def decorate(text: str | None, ids: dict[str, dict]) -> str | None:
    if not text or not ids:
        return text
    out, pos, skip = [], 0, 0
    for m in _TOKEN.finditer(text):
        token = m.group(0)
        if token.startswith("<"):
            if re.match(r"<(code|pre|tg-emoji)\b", token):
                skip += 1
            elif re.match(r"</(code|pre|tg-emoji)>", token):
                skip -= 1
            continue
        if skip:
            continue
        after = re.sub(r"<[^>]+>", "", text[m.end() : m.end() + 160]).lstrip()
        item = _pick(token, after, ids)
        if item:
            out.append(text[pos : m.start()] + f'<tg-emoji emoji-id="{item["id"]}">{item.get("alt") or token}</tg-emoji>')
            pos = m.end()
    return "".join(out) + text[pos:]


def dress(markup: dict | None, lang: str, ids: dict[str, dict]) -> dict | None:
    """Inline yoki pastki klaviatura (dict): yozuvlar tarjima qilinadi, boshidagi emoji premium ikonkaga aylanadi."""
    field = next((f for f in ("inline_keyboard", "keyboard") if markup and markup.get(f)), None)
    if not field:
        return markup
    rows = []
    for row in markup[field]:
        new = []
        for button in row:
            button = {**button, "text": translate(button["text"], lang, short=True)}
            m = _LEAD.match(button["text"]) if ids and not button.get("icon_custom_emoji_id") else None
            item = _pick(m.group(1), button["text"][m.end() :], ids) if m else None
            if item:
                button |= {"text": button["text"][m.end() :], "icon_custom_emoji_id": item["id"]}
            new.append(button)
        rows.append(new)
    return {**markup, field: rows}


# ───────────── Admin ↔ mijoz yozishmasi ─────────────


async def remember_relay(pairs: list[tuple[int, int]], telegram_id: int | None) -> None:
    """(chat, xabar) juftliklariga Reply qilinsa, javob shu mijozga boradi."""
    if not telegram_id or not pairs:
        return
    async with SessionLocal() as session:
        for chat_id, message_id in pairs:
            await session.merge(BotRelay(chat_id=chat_id, message_id=message_id, telegram_id=telegram_id))
        await session.commit()


async def relay_target(chat_id: int, message_id: int) -> int | None:
    async with SessionLocal() as session:
        return await session.scalar(
            select(BotRelay.telegram_id).where(BotRelay.chat_id == chat_id, BotRelay.message_id == message_id)
        )
