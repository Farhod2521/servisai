"""Fragment bozori vitrinasi (username, +888 raqamlar, kolleksion sovg'alar) — ochiq ro'yxat va buyurtmaga tayyorlash."""

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..deps import CurrentUser, SessionDep
from ..supplier import fragment_market as fm

router = APIRouter(prefix="/market", tags=["market"])


class MarketItem(BaseModel):
    slug: str
    name: str
    title: str
    kind: str
    status: str | None
    ends_at: str | None
    ton: float | None
    price: int | None
    buyable: bool
    url: str
    image: str | None


class MarketList(BaseModel):
    items: list[MarketItem]
    next_offset: str | None
    ton_uzs: int
    markup: float


class MarketStatus(BaseModel):
    available: bool


class Prepare(BaseModel):
    slug: str = Field(min_length=3, max_length=200, pattern=r"^(username|number|gift)/[A-Za-z0-9_\-+]+$")


class Prepared(BaseModel):
    product_id: str
    title: str
    price: int
    ton: float | None


@router.get("/status", response_model=MarketStatus)
async def market_status():
    return MarketStatus(available=await fm.available())


@router.get("/{kind}", response_model=MarketList)
async def market_list(
    kind: fm.Kind,
    q: str = Query(default="", max_length=64),
    filter: fm.Filter = "sale",
    sort: fm.Sort = "price_asc",
    offset: str | None = Query(default=None, max_length=64),
):
    try:
        return await fm.search(kind, q, filter, sort, offset)
    except fm.MarketError as e:
        raise HTTPException(e.status, e.message)


@router.post("/prepare", response_model=Prepared)
async def market_prepare(data: Prepare, _: CurrentUser, session: SessionDep):
    """Sotuvdagi element uchun buyurtma mahsulotini tayyorlaydi; keyin oddiy POST /orders (customer_input — hamyon)."""
    try:
        p = await fm.prepare(session, data.slug)
    except fm.MarketError as e:
        raise HTTPException(e.status, e.message)
    return Prepared(product_id=p.id, title=p.name, price=p.price, ton=(p.supplier_meta or {}).get("ton"))
