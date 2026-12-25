import asyncio
import logging
import mimetypes
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from . import brand_logos, channel, integrations

# python:3.12-slim da .webp turi ro‘yxatda yo‘q — logolar text/plain bo‘lib ketmasin
mimetypes.add_type("image/webp", ".webp")
from .config import settings
from .logos import PUBLIC_FOLDERS, media_dir
from .routers import admin, announcements, channel as channel_router, integrations as integrations_router, market, auth, orders, products, referrals, showroom, site, suggestions, supplier, users, wallet
from .supplier import client as supplier_client
from .supplier import fragment, moonum
from .supplier.sync import run_forever as supplier_sync_forever


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Admin paneldagi Integratsiyalar (.env ustidan yozilgan qiymatlar) — avval shular qo‘llanadi
    try:
        await integrations.refresh()
    except Exception:  # noqa: BLE001 — baza hali tayyor bo‘lmasa .env qiymatlari bilan davom etamiz
        logging.getLogger(__name__).exception("Integratsiyalarni o‘qib bo‘lmadi")
    # Ta’minotchi katalogi fonda yangilanib turadi (kalit .env da bo‘lsa)
    tasks = [asyncio.create_task(integrations.run_refresher(integrations.RESTART_BACKEND, "backend"))]
    if supplier_client.enabled():
        tasks.append(asyncio.create_task(supplier_sync_forever(settings.supplier_sync_seconds)))
    if moonum.enabled():
        tasks.append(asyncio.create_task(moonum.run_sync(settings.moonum_sync_seconds)))
        tasks.append(asyncio.create_task(moonum.run_worker()))
    else:
        # Kalit olib tashlangan — oldin qo‘shilgan raqamlar saytda qolib, sotilib ketmasin
        await moonum.hide_all()
    if fragment.enabled():
        tasks.append(asyncio.create_task(fragment.run_sync(settings.fragment_sync_seconds)))
        tasks.append(asyncio.create_task(fragment.run_worker()))
    # Guruh/kanalga mahsulot e'lonlari (navbat) va yangi mahsulotlarni avto-yuborish
    tasks.append(asyncio.create_task(channel.run_worker()))
    tasks.append(asyncio.create_task(channel.run_watcher()))
    tasks.append(asyncio.create_task(channel.run_scheduler()))
    yield
    for task in tasks:
        task.cancel()


app = FastAPI(
    title="servisai.uz API", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan
)

# Katalog yuzlab mahsulotdan iborat — siqib yuboriladi
app.add_middleware(GZipMiddleware, minimum_size=2000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api")
api.include_router(auth.router)
api.include_router(users.router)
api.include_router(products.router)
api.include_router(orders.router)
api.include_router(orders.admin_router)
api.include_router(wallet.router)
api.include_router(wallet.admin_router)
api.include_router(admin.router)
api.include_router(referrals.router)
api.include_router(suggestions.router)
api.include_router(suggestions.admin_router)
api.include_router(announcements.router)
api.include_router(announcements.admin_router)
api.include_router(supplier.router)
api.include_router(site.router)
api.include_router(site.admin_router)
api.include_router(showroom.router)
api.include_router(showroom.admin_router)
api.include_router(channel_router.router)
api.include_router(integrations_router.router)
api.include_router(market.router)


@api.get("/health", tags=["system"])
async def health():
    return {"status": "ok"}


app.include_router(api)
# Faqat logolar va e’lon rasmlari ommaga ochiq (cheklar media/receipts da yopiq qoladi)
for _folder in PUBLIC_FOLDERS:
    app.mount(f"/api/media/{_folder}", StaticFiles(directory=media_dir(_folder)), name=_folder)
# Brend logotiplari (botdagi premium emoji rasmlari) — kod bilan birga keladi
app.mount(brand_logos.URL_PREFIX.rstrip("/"), StaticFiles(directory=brand_logos.STATIC_DIR), name="brands")
