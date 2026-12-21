"""Sayt holati: profilaktika (texnik ishlar) rejimi. Yoqilganda sayt oddiy mehmonlarga ko'rinmaydi,
o'rniga «Profilaktika ishlari olib borilmoqda» sahifasi chiqadi. Adminlar saytni odatdagidek ko'radi."""

from fastapi import APIRouter
from pydantic import BaseModel

from .. import app_settings, integrations
from ..deps import AdminUser

KEY = "maintenance"

router = APIRouter(prefix="/site", tags=["site"])
admin_router = APIRouter(prefix="/admin/site", tags=["admin"])


class SiteStatus(BaseModel):
    maintenance: bool
    # «Yordam / Admin» havolasi uchun Telegram username (Integratsiyalar → adminlardan tanlanadi)
    support: str = ""


async def maintenance_on() -> bool:
    return await app_settings.get(KEY) == "1"


@router.get("/status", response_model=SiteStatus)
async def site_status():
    return SiteStatus(maintenance=await maintenance_on(), support=integrations.support_username())


@admin_router.put("/maintenance", response_model=SiteStatus)
async def set_maintenance(data: SiteStatus, _: AdminUser):
    await app_settings.put(KEY, "1" if data.maintenance else "0")
    return SiteStatus(maintenance=data.maintenance, support=integrations.support_username())
