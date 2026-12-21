"""Admin: Telegram guruh/kanalga mahsulot e'lonlarini yuborish va sozlash."""

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from .. import app_settings, channel
from ..config import settings
from ..deps import AdminUser, SessionDep
from ..models import Product

router = APIRouter(prefix="/admin/channel", tags=["admin"])


class ChannelState(BaseModel):
    chats: str
    auto: bool
    bot_username: str
    queue: int
    sent: int
    failed: int
    last_error: str


class ChannelUpdate(BaseModel):
    chats: str | None = Field(default=None, max_length=300)
    auto: bool | None = None


class PostRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


class ChatCheck(BaseModel):
    chat: str
    ok: bool
    title: str | None
    type: str | None
    status: str | None
    error: str | None


async def _state() -> ChannelState:
    return ChannelState(
        chats=", ".join(await channel.chats()),
        auto=await channel.auto_on(),
        bot_username=settings.telegram_bot_username,
        queue=channel.pending(),
        **channel.stats,
    )


@router.get("", response_model=ChannelState)
async def get_channel(_: AdminUser):
    return await _state()


@router.put("", response_model=ChannelState)
async def update_channel(data: ChannelUpdate, _: AdminUser):
    if data.chats is not None:
        await app_settings.put("channel:chats", data.chats.strip())
    if data.auto is not None:
        if data.auto and not await channel.auto_on():
            await channel.mark_now()  # faqat bundan keyin qo'shilganlar yuboriladi
        await app_settings.put("channel:auto", "1" if data.auto else "0")
    return await _state()


@router.get("/check", response_model=list[ChatCheck])
async def check_chats(_: AdminUser):
    return [await channel.check(c) for c in await channel.chats()]


@router.post("/post", response_model=ChannelState)
async def post_products(data: PostRequest, _: AdminUser, session: SessionDep):
    if not settings.telegram_bot_token or not settings.telegram_bot_username:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Bot sozlanmagan (TELEGRAM_BOT_TOKEN / TELEGRAM_BOT_USERNAME)")
    if not await channel.chats():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Guruh yoki kanal ko'rsatilmagan")
    ids = list(dict.fromkeys(data.ids))
    found = set(await session.scalars(select(Product.id).where(Product.id.in_(ids), Product.is_active)))
    if not found:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Saytda ko'rinadigan mahsulot tanlanmagan")
    channel.enqueue([i for i in ids if i in found])
    return await _state()


class PreviewButton(BaseModel):
    text: str
    url: str


class Preview(BaseModel):
    html: str
    buttons: list[PreviewButton]


@router.get("/preview/{product_id}", response_model=Preview)
async def preview(product_id: str, _: AdminUser, session: SessionDep):
    p = await session.get(Product, product_id)
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Mahsulot topilmadi")
    rows = channel.post_keyboard(p)["inline_keyboard"]
    return Preview(html=channel.post_text(p), buttons=[PreviewButton(text=b["text"], url=b["url"]) for r in rows for b in r])
