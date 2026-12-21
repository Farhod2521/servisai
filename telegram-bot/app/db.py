"""SQLite baza: foydalanuvchilar, balans, buyurtmalar, to'lovlar, sozlamalar va narxlar.

Balans har doim bitta SQL so'rovda o'zgaradi (UPDATE ... WHERE balance >= ?), shuning uchun
ikki marta bosilgan tugma pulni ikki marta yecha olmaydi.
"""

import asyncio
import json
import time
from typing import Any

import aiosqlite

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    username TEXT,
    balance INTEGER NOT NULL DEFAULT 0,
    banned INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS price_overrides (
    product_key TEXT PRIMARY KEY,
    price INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    provider TEXT NOT NULL,
    product_key TEXT NOT NULL,
    title TEXT NOT NULL,
    price INTEGER NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    ext_ref TEXT,
    delivery TEXT,
    note TEXT,
    extra TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, id);
CREATE INDEX IF NOT EXISTS orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS topups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    photo TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    kind TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
"""

DEFAULTS = {
    "markup:canboso": "25",   # ta'minotchi narxiga ustama, %
    "markup:moonum": "40",
    "markup:fragment": "12",
    "usd_rate": "0",          # 0 — Markaziy bank kursi avtomatik
    "card_number": "",
    "card_holder": "",
    "support": "",            # yordam uchun @username
    "enabled:canboso": "1",
    "enabled:moonum": "1",
    "enabled:fragment": "1",
    "topup_min": "5000",
}

# Buyurtma holatlari
PROCESSING = "processing"      # ta'minotchi bajarmoqda
WAIT_CODE = "wait_code"        # Moonum: raqam berildi, kod kutilmoqda
COMPLETED = "completed"
CANCELLED = "cancelled"        # pul qaytarildi
REVIEW = "review"              # natija noma'lum — admin tekshiradi

_db: aiosqlite.Connection | None = None
_lock = asyncio.Lock()  # bitta ulanish: yozuvlar navbat bilan, birining commit/rollback'i boshqasiga tegmasin


def now() -> int:
    return int(time.time())


async def connect() -> None:
    global _db
    settings.db_path.parent.mkdir(parents=True, exist_ok=True)
    _db = await aiosqlite.connect(settings.db_path)
    _db.row_factory = aiosqlite.Row
    await _db.execute("PRAGMA journal_mode=WAL")
    await _db.executescript(SCHEMA)
    for key, value in DEFAULTS.items():
        await _db.execute("INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)", (key, value))
    await _db.commit()


async def close() -> None:
    if _db is not None:
        await _db.close()


def db() -> aiosqlite.Connection:
    assert _db is not None, "db.connect() chaqirilmagan"
    return _db


async def fetchone(sql: str, *args) -> aiosqlite.Row | None:
    async with db().execute(sql, args) as cur:
        return await cur.fetchone()


async def fetchall(sql: str, *args) -> list[aiosqlite.Row]:
    async with db().execute(sql, args) as cur:
        return list(await cur.fetchall())


async def execute(sql: str, *args, lastrowid: bool = False) -> int:
    """Yozuv: o'zgargan qatorlar soni (yoki lastrowid=True bo'lsa yangi qator ID si)."""
    async with _lock:
        cur = await db().execute(sql, args)
        await db().commit()
    return int(cur.lastrowid if lastrowid else cur.rowcount)


async def scalar(sql: str, *args) -> Any:
    row = await fetchone(sql, *args)
    return row[0] if row else None


# ---------- Sozlamalar ----------

_settings_cache: dict[str, str] = {}


async def get_setting(key: str) -> str:
    if key not in _settings_cache:
        _settings_cache[key] = await scalar("SELECT value FROM settings WHERE key = ?", key) or DEFAULTS.get(key, "")
    return _settings_cache[key]


async def set_setting(key: str, value: str) -> None:
    async with _lock:
        await db().execute("INSERT OR REPLACE INTO settings(key, value) VALUES (?, ?)", (key, value))
        await db().commit()
    _settings_cache[key] = value


async def get_float(key: str) -> float:
    try:
        return float(await get_setting(key))
    except ValueError:
        return float(DEFAULTS.get(key, 0))


# ---------- Foydalanuvchilar ----------


async def upsert_user(user_id: int, name: str, username: str | None) -> bool:
    """Yangi foydalanuvchi bo'lsa True."""
    async with _lock:
        cur = await db().execute(
            "UPDATE users SET name = ?, username = ? WHERE id = ?", (name, username, user_id)
        )
        created = cur.rowcount == 0
        if created:
            await db().execute(
                "INSERT INTO users(id, name, username, created_at) VALUES (?, ?, ?, ?)", (user_id, name, username, now())
            )
        await db().commit()
    return created


async def get_user(user_id: int) -> aiosqlite.Row | None:
    return await fetchone("SELECT * FROM users WHERE id = ?", user_id)


async def balance(user_id: int) -> int:
    return int(await scalar("SELECT balance FROM users WHERE id = ?", user_id) or 0)


async def change_balance(user_id: int, amount: int, kind: str, note: str = "", *, require: bool = False) -> bool:
    """Balansni o'zgartiradi. require=True bo'lsa, pul yetmasa hech narsa qilmay False qaytaradi."""
    async with _lock:
        if require and amount < 0:
            cur = await db().execute(
                "UPDATE users SET balance = balance + ? WHERE id = ? AND balance >= ?", (amount, user_id, -amount)
            )
        else:
            cur = await db().execute("UPDATE users SET balance = balance + ? WHERE id = ?", (amount, user_id))
        if cur.rowcount != 1:
            return False
        await db().execute(
            "INSERT INTO transactions(user_id, amount, kind, note, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, amount, kind, note, now()),
        )
        await db().commit()
    return True


# ---------- Narxlar (admin o'zgartiradi) ----------


async def price_override(product_key: str) -> int | None:
    value = await scalar("SELECT price FROM price_overrides WHERE product_key = ?", product_key)
    return int(value) if value is not None else None


async def all_overrides() -> dict[str, int]:
    return {r["product_key"]: int(r["price"]) for r in await fetchall("SELECT product_key, price FROM price_overrides")}


async def set_override(product_key: str, price: int, title: str) -> None:
    await execute(
        "INSERT OR REPLACE INTO price_overrides(product_key, price, title, updated_at) VALUES (?, ?, ?, ?)",
        product_key, price, title, now(),
    )


async def drop_override(product_key: str) -> None:
    await execute("DELETE FROM price_overrides WHERE product_key = ?", product_key)


# ---------- Buyurtmalar ----------


async def create_order(user_id: int, provider: str, product_key: str, title: str, price: int, cost_usd: float, extra: dict) -> int:
    return await execute(
        "INSERT INTO orders(user_id, provider, product_key, title, price, cost_usd, status, extra, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        user_id, provider, product_key, title, price, cost_usd, PROCESSING, json.dumps(extra, ensure_ascii=False), now(), now(),
        lastrowid=True,
    )


async def update_order(order_id: int, **fields) -> None:
    fields["updated_at"] = now()
    cols = ", ".join(f"{k} = ?" for k in fields)
    await execute(f"UPDATE orders SET {cols} WHERE id = ?", *fields.values(), order_id)


async def get_order(order_id: int) -> aiosqlite.Row | None:
    return await fetchone("SELECT * FROM orders WHERE id = ?", order_id)


async def refund_order(order_id: int, note: str) -> bool:
    """Buyurtmani bekor qilib pulni qaytaradi (faqat bir marta)."""
    changed = await execute(
        "UPDATE orders SET status = ?, note = ?, updated_at = ? WHERE id = ? AND status NOT IN (?, ?)",
        CANCELLED, note, now(), order_id, CANCELLED, COMPLETED,
    )
    if changed != 1:
        return False
    order = await get_order(order_id)
    await change_balance(order["user_id"], order["price"], "refund", f"#{order_id} qaytarildi")
    return True
