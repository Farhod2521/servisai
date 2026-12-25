"""Bosh sahifa vitrinasi logolari: admin brend uchun alohida rasm yuklaydi va aylanishini yoqib-o‘chiradi."""

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from ..deps import AdminUser, SessionDep
from ..logos import MAX_LOGO_SIZE, LogoError, delete_image, save_image
from ..models import ShowroomLogo

FOLDER = "showroom"

router = APIRouter(prefix="/showroom", tags=["showroom"])
admin_router = APIRouter(prefix="/admin/showroom", tags=["admin"])


class LogoOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    image_url: str | None
    shown: bool | None


class ShownIn(BaseModel):
    key: str = Field(min_length=1, max_length=128)
    shown: bool


async def _row(session: SessionDep, key: str) -> ShowroomLogo:
    row = await session.get(ShowroomLogo, key)
    if row is None:
        row = ShowroomLogo(key=key)
        session.add(row)
    return row


@router.get("/logos", response_model=list[LogoOut])
async def list_logos(session: SessionDep):
    return (await session.scalars(select(ShowroomLogo).order_by(ShowroomLogo.key))).all()


@admin_router.put("/logos", response_model=LogoOut)
async def set_shown(data: ShownIn, _: AdminUser, session: SessionDep):
    row = await _row(session, data.key)
    row.shown = data.shown
    await session.commit()
    await session.refresh(row)
    return row


@admin_router.post("/logos/image", response_model=LogoOut)
async def upload_image(
    _: AdminUser,
    session: SessionDep,
    key: str = Form(min_length=1, max_length=128),
    file: UploadFile = File(...),
):
    try:
        url = save_image(await file.read(MAX_LOGO_SIZE + 1), FOLDER)
    except LogoError as e:
        raise HTTPException(e.status, e.message)
    row = await _row(session, key)
    old, row.image_url = row.image_url, url
    await session.commit()
    delete_image(old, FOLDER)
    await session.refresh(row)
    return row


@admin_router.delete("/logos/image", response_model=LogoOut)
async def remove_image(_: AdminUser, session: SessionDep, key: str = Query(min_length=1, max_length=128)):
    """Yuklangan rasmni olib tashlaydi — vitrinada yana standart brend logosi aylanadi."""
    row = await session.get(ShowroomLogo, key)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Bu brend uchun rasm yuklanmagan")
    old, row.image_url = row.image_url, None
    await session.commit()
    delete_image(old, FOLDER)
    await session.refresh(row)
    return row
