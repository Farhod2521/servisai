from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from .. import app_settings
from ..deps import SessionDep
from ..models import Product
from ..schemas import ProductOut
from ..stock import attach_sold_counts

router = APIRouter(prefix="/products", tags=["products"])


async def _closed_sources() -> list[str]:
    """Admin botda o‘chirgan bo‘limlar (masalan Fragment) saytda ko‘rinmaydi."""
    return [s for s in ("canboso", "moonum", "fragment") if not await app_settings.enabled(s)]


@router.get("", response_model=list[ProductOut])
async def list_products(session: SessionDep):
    # Fragment bozori elementlari (fm-…) katalogda emas, alohida /fragment sahifasida
    query = select(Product).where(Product.is_active, Product.source != "fragment_market")
    closed = await _closed_sources()
    if closed:
        query = query.where(Product.source.not_in(closed))
    products = (await session.scalars(query.order_by(Product.sort_order, Product.name))).all()
    return await attach_sold_counts(session, products)


@router.get("/{product_id}", response_model=ProductOut)
async def get_product(product_id: str, session: SessionDep):
    product = await session.get(Product, product_id)
    if product is None or not product.is_active or product.source in await _closed_sources():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Mahsulot topilmadi")
    await attach_sold_counts(session, [product])
    return product
