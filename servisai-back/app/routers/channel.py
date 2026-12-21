"""Admin: Telegram guruh/kanalga mahsulot e'lonlari — manzil, jadval (har N daqiqada), avto-yangi, qo'lda yuborish."""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from .. import app_settings, channel
from ..config import settings
from ..deps import AdminUser, SessionDep
from ..models import Product

router = APIRouter(prefix="/admin/channel", tags=["admin"])


class LogEntry(BaseModel):
    id: str | None
    name: str
    source: str | None
    at: str
    ok: bool
    error: str | None = None
    manual: bool = False


class ChannelState(BaseModel):
    chats: str
    auto: bool
    bot_username: str
    queue: int
    sent: int
    failed: int
    last_error: str
    # Jadval
    schedule: bool
    interval: int
    mode: Literal["random", "sequential"]
    sources: list[str]
    hours: str
    next_at: datetime | None
    in_hours: bool
    source_counts: dict[str, int]
    log: list[LogEntry]


class ChannelUpdate(BaseModel):
    auto: bool | None = None
    schedule: bool | None = None
    interval: int | None = Field(default=None, ge=5, le=1440)
    mode: Literal["random", "sequential"] | None = None
    sources: list[Literal["canboso", "fragment", "moonum", "own"]] | None = None
    hours: str | None = Field(default=None, max_length=10, pattern=r"^(\s*\d{1,2}\s*-\s*\d{1,2}\s*)?$")


class PostRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


class ChatCheck(BaseModel):
    chat: str
    ok: bool
    title: str | None
    type: str | None
    status: str | None
    error: str | None


async def _state(session) -> ChannelState:
    conf = await channel.schedule_conf()
    rows = await session.execute(
        select(Product.source, func.count())
        .where(Product.is_active, (Product.stock.is_(None)) | (Product.stock > 0))
        .group_by(Product.source)
    )
    return ChannelState(
        chats=", ".join(await channel.chats()),
        auto=await channel.auto_on(),
        bot_username=settings.telegram_bot_username,
        queue=channel.pending(),
        **channel.stats,
        schedule=conf["enabled"],
        interval=conf["interval"],
        mode=conf["mode"],
        sources=conf["sources"],
        hours=conf["hours"],
        next_at=await channel.next_at(),
        in_hours=channel.in_hours(conf["hours"]),
        source_counts={s: n for s, n in rows},
        log=[LogEntry(**e) for e in await channel.read_log()],
    )


def _ready() -> None:
    if not settings.telegram_bot_token or not settings.telegram_bot_username:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Bot sozlanmagan (TELEGRAM_BOT_TOKEN / TELEGRAM_BOT_USERNAME)")


@router.get("", response_model=ChannelState)
async def get_channel(_: AdminUser, session: SessionDep):
    return await _state(session)


@router.put("", response_model=ChannelState)
async def update_channel(data: ChannelUpdate, _: AdminUser, session: SessionDep):
    if data.auto is not None:
        if data.auto and not await channel.auto_on():
            await channel.mark_now()  # faqat bundan keyin qo'shilganlar yuboriladi
        await app_settings.put("channel:auto", "1" if data.auto else "0")
    if data.interval is not None:
        await app_settings.put("channel:interval", str(data.interval))
    if data.mode is not None:
        await app_settings.put("channel:mode", data.mode)
    if data.sources is not None:
        await app_settings.put("channel:sources", ",".join(dict.fromkeys(data.sources)))
    if data.hours is not None:
        await app_settings.put("channel:hours", data.hours.replace(" ", ""))
    if data.schedule is not None:
        await app_settings.put("channel:schedule", "1" if data.schedule else "0")
    return await _state(session)


@router.get("/check", response_model=list[ChatCheck])
async def check_chats(_: AdminUser):
    return [await channel.check(c) for c in await channel.chats()]


@router.post("/post", response_model=ChannelState)
async def post_products(data: PostRequest, _: AdminUser, session: SessionDep):
    _ready()
    if not await channel.chats():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Guruh yoki kanal ko'rsatilmagan")
    ids = list(dict.fromkeys(data.ids))
    found = set(await session.scalars(select(Product.id).where(Product.id.in_(ids), Product.is_active)))
    if not found:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Saytda ko'rinadigan mahsulot tanlanmagan")
    channel.enqueue([i for i in ids if i in found])
    return await _state(session)


@router.post("/post-next", response_model=ChannelState)
async def post_next(_: AdminUser, session: SessionDep):
    """Jadval tartibidagi navbatdagi (yoki tasodifiy) mahsulotni hozir yuborish."""
    _ready()
    entry = await channel.post_one(manual=True)
    if not entry["ok"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, entry["error"] or "Yuborilmadi")
    return await _state(session)


class PreviewButton(BaseModel):
    text: str
    url: str


class Preview(BaseModel):
    id: str
    name: str
    html: str
    buttons: list[PreviewButton]


@router.get("/preview/{product_id}", response_model=Preview)
async def preview(product_id: str, _: AdminUser, session: SessionDep):
    # "_next" — jadval bo'yicha keyingi (tasodifiy rejimda — istalgan) mahsulot
    p = await channel.pick(await channel.schedule_conf()) if product_id == "_next" else await session.get(Product, product_id)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Mahsulot topilmadi")
    rows = channel.post_keyboard(p)["inline_keyboard"]
    return Preview(id=p.id, name=p.name, html=channel.post_text(p), buttons=[PreviewButton(text=b["text"], url=b["url"]) for r in rows for b in r])
