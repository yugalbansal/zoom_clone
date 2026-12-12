"""Scheduler: booking pages and availability polls.

Booking pages replace the old localStorage names: each page has a public
slug at /book/{slug} where a visitor picks a slot and gets a real instant
meeting on the owner's account. Polls publish the owner's offered slots;
invitees answer with a chosen slot, visible to the owner.
"""

import json
import re
import secrets
import threading
from datetime import datetime, timedelta, timezone
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.ratelimit import check_rate_limit
from app.core.security import get_account_user, get_current_user
from app.db.database import get_db
from app.models.meeting import Meeting
from app.models.user import User, utcnow
from app.models.workspace import AvailabilityPoll, BookingPage, PollResponse
from app.services import meetings as meeting_service

router = APIRouter(prefix="/api/scheduler", tags=["scheduler"])


def _slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40] or "page"
    # 64 bits of entropy: slugs are public URLs, not secrets, but they
    # should not be enumerable by guessing the owner's name.
    return f"{base}-{secrets.token_hex(8)}"


def _clean_name(value: str) -> str:
    cleaned = "".join(ch if ch >= " " and ch != "\x7f" else " " for ch in value or "")
    return re.sub(r"\s+", " ", cleaned).strip()


Name200 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Name120 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]

# Serialises booking conflict-check + insert per owner in this single
# backend process, so concurrent requests cannot double-book a slot.
_booking_locks: dict[int, threading.Lock] = {}
_booking_locks_guard = threading.Lock()


def _booking_lock(owner_id: int) -> threading.Lock:
    with _booking_locks_guard:
        return _booking_locks.setdefault(owner_id, threading.Lock())


class BookingPageRequest(BaseModel):
    name: Name200
    kind: str = Field(default="one-on-one", max_length=20)
    duration_minutes: int = Field(default=30, ge=5, le=480)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _clean_name(value)

    @field_validator("kind")
    @classmethod
    def supported_kind(cls, value: str) -> str:
        if value != "one-on-one":
            raise ValueError("Only one-on-one booking pages are supported")
        return value


class BookingPageResponse(BaseModel):
    id: int
    name: str
    slug: str
    kind: str = "one-on-one"
    duration_minutes: int = 30
    active: bool = True
    host_name: str = ""


class BookSlotRequest(BaseModel):
    visitor_name: Name120
    start_time: datetime

    @field_validator("visitor_name")
    @classmethod
    def clean_visitor_name(cls, value: str) -> str:
        cleaned = _clean_name(value)
        if not cleaned:
            raise ValueError("Enter your name")
        return cleaned

    @field_validator("start_time")
    @classmethod
    def timezone_required(cls, value: datetime) -> datetime:
        if value.tzinfo is None:
            raise ValueError("Booking time must include a time zone")
        return value


class PollRequest(BaseModel):
    name: Name200
    duration_minutes: int = Field(default=30, ge=5, le=480)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    slots: list[str] = Field(default=[], max_length=200)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _clean_name(value)

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Choose a valid time zone")
        return value

    @field_validator("slots")
    @classmethod
    def valid_slots(cls, values: list[str]) -> list[str]:
        now = datetime.now(timezone.utc)
        normalised: list[str] = []
        for value in values:
            try:
                parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError:
                raise ValueError("Poll times must be valid ISO date-time values")
            if parsed.tzinfo is None:
                raise ValueError("Poll times must include a time zone")
            parsed = parsed.astimezone(timezone.utc)
            if parsed <= now:
                raise ValueError("Poll times must be in the future")
            if parsed > now + timedelta(days=365):
                raise ValueError("Poll times must be within the next year")
            stamp = parsed.isoformat()
            if stamp not in normalised:
                normalised.append(stamp)
        if not normalised:
            raise ValueError("Select at least one future time")
        return normalised


class PollResponseOut(BaseModel):
    id: int
    name: str
    slug: str
    duration_minutes: int = 30
    timezone: str = "Asia/Kolkata"
    slots: list[str] = []
    responses: list[dict] = []


class PollAnswerRequest(BaseModel):
    responder_name: Name120
    chosen_slot: str = Field(min_length=1, max_length=64)

    @field_validator("responder_name")
    @classmethod
    def clean_responder_name(cls, value: str) -> str:
        cleaned = _clean_name(value)
        if not cleaned:
            raise ValueError("Enter your name")
        return cleaned


def _page_out(page: BookingPage) -> BookingPageResponse:
    return BookingPageResponse(
        id=page.id,
        name=page.name,
        slug=page.slug,
        kind=page.kind or "one-on-one",
        duration_minutes=page.duration_minutes,
        active=bool(page.active),
        host_name=page.user.name if page.user else "",
    )


def _poll_out(poll: AvailabilityPoll, db: Session, include_responses: bool) -> PollResponseOut:
    try:
        slots = json.loads(poll.slots_json or "[]")
        if not isinstance(slots, list):
            slots = []
    except (ValueError, TypeError):
        slots = []
    responses: list[dict] = []
    if include_responses:
        rows = db.scalars(
            select(PollResponse).where(PollResponse.poll_id == poll.id)
        ).all()
        responses = [
            {"responder_name": r.responder_name, "chosen_slot": r.chosen_slot}
            for r in rows
        ]
    return PollResponseOut(
        id=poll.id,
        name=poll.name,
        slug=poll.slug,
        duration_minutes=poll.duration_minutes,
        timezone=poll.timezone or "Asia/Kolkata",
        slots=[str(s) for s in slots],
        responses=responses,
    )


@router.get("/booking-pages", response_model=list[BookingPageResponse])
def list_booking_pages(
    db: Session = Depends(get_db), current_user: User = Depends(get_account_user)
):
    rows = db.scalars(
        select(BookingPage)
        .where(BookingPage.user_id == current_user.id)
        .order_by(BookingPage.created_at.desc())
    ).all()
    return [_page_out(p) for p in rows]


@router.post("/booking-pages", response_model=BookingPageResponse, status_code=status.HTTP_201_CREATED)
def create_booking_page(
    payload: BookingPageRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "workspace_write", current_user.email)
    page = BookingPage(
        user_id=current_user.id,
        name=payload.name.strip()[:200],
        slug=_slugify(payload.name),
        kind=payload.kind or "one-on-one",
        duration_minutes=payload.duration_minutes,
    )
    db.add(page)
    db.commit()
    db.refresh(page)
    return _page_out(page)


@router.get("/booking-pages/{slug}", response_model=BookingPageResponse)
def get_public_booking_page(slug: str, request: Request, db: Session = Depends(get_db)):
    check_rate_limit(request, "public_read", slug)
    page = db.scalar(select(BookingPage).where(BookingPage.slug == slug))
    if page is None or not page.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Booking page not found")
    return _page_out(page)


@router.post("/booking-pages/{slug}/book")
def book_slot(
    slug: str,
    payload: BookSlotRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Public booking: creates a scheduled meeting on the owner's account
    and returns its code so the visitor can join at the appointed time."""
    check_rate_limit(request, "public_write", slug)
    page = db.scalar(select(BookingPage).where(BookingPage.slug == slug))
    if page is None or not page.active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Booking page not found")
    owner = db.get(User, page.user_id)
    if owner is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Booking page owner not found")
    start = payload.start_time
    if start.tzinfo is not None:
        from datetime import timezone

        start = start.astimezone(timezone.utc).replace(tzinfo=None)
    if start <= utcnow():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose a future time")
    if start > utcnow() + timedelta(days=365):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose a time within the next year")
    end = start + timedelta(minutes=page.duration_minutes)
    # Conflict check and insert under one per-owner lock: without it,
    # concurrent bookings of the same slot can all pass the check.
    with _booking_lock(owner.id):
        conflicts = db.scalars(
            select(Meeting).where(
                Meeting.host_id == owner.id,
                Meeting.type == "scheduled",
                Meeting.status.in_(("scheduled", "live")),
                Meeting.start_time < end,
            )
        ).all()
        if any(
            start < meeting.start_time + timedelta(minutes=meeting.duration_minutes)
            for meeting in conflicts
        ):
            raise HTTPException(status.HTTP_409_CONFLICT, "That time is no longer available")
        meeting = meeting_service._create_with_unique_code(
            db,
            Meeting(
                host_id=owner.id,
                type="scheduled",
                title=f"{page.name} with {payload.visitor_name.strip()}",
                description=f"Booked via {page.name}",
                start_time=start,
                duration_minutes=page.duration_minutes,
                status="scheduled",
            ),
        )
    code = meeting.meeting_code
    return {
        "meeting_code": code,
        "formatted_code": f"{code[:3]} {code[3:7]} {code[7:]}",
        "title": meeting.title,
        "start_time": meeting.start_time.isoformat(),
    }


@router.get("/polls", response_model=list[PollResponseOut])
def list_polls(db: Session = Depends(get_db), current_user: User = Depends(get_account_user)):
    rows = db.scalars(
        select(AvailabilityPoll)
        .where(AvailabilityPoll.user_id == current_user.id)
        .order_by(AvailabilityPoll.created_at.desc())
    ).all()
    return [_poll_out(p, db, include_responses=True) for p in rows]


@router.post("/polls", response_model=PollResponseOut, status_code=status.HTTP_201_CREATED)
def create_poll(
    payload: PollRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "workspace_write", current_user.email)
    slots = [str(s)[:64] for s in payload.slots if str(s).strip()][:200]
    poll = AvailabilityPoll(
        user_id=current_user.id,
        name=payload.name.strip()[:200],
        slug=_slugify(payload.name),
        duration_minutes=payload.duration_minutes,
        timezone=payload.timezone or "Asia/Kolkata",
        slots_json=json.dumps(slots),
    )
    db.add(poll)
    db.commit()
    db.refresh(poll)
    return _poll_out(poll, db, include_responses=False)


@router.get("/polls/{slug}", response_model=PollResponseOut)
def get_public_poll(slug: str, request: Request, db: Session = Depends(get_db)):
    check_rate_limit(request, "public_read", slug)
    poll = db.scalar(select(AvailabilityPoll).where(AvailabilityPoll.slug == slug))
    if poll is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Poll not found")
    return _poll_out(poll, db, include_responses=False)


@router.post("/polls/{slug}/answer")
def answer_poll(
    slug: str,
    payload: PollAnswerRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    check_rate_limit(request, "public_write", slug)
    poll = db.scalar(select(AvailabilityPoll).where(AvailabilityPoll.slug == slug))
    if poll is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Poll not found")
    try:
        offered = json.loads(poll.slots_json or "[]")
    except (ValueError, TypeError):
        offered = []
    if payload.chosen_slot not in [str(s) for s in offered]:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "That time was not offered in this poll"
        )
    # One response per responder: answering again updates the choice
    # instead of stuffing the poll with duplicates.
    name = payload.responder_name.strip()[:120]
    existing = db.scalar(
        select(PollResponse).where(
            PollResponse.poll_id == poll.id,
            func.lower(PollResponse.responder_name) == name.lower(),
        )
    )
    if existing is not None:
        existing.chosen_slot = payload.chosen_slot
        db.commit()
        return {"detail": "Response updated"}
    row = PollResponse(
        poll_id=poll.id,
        responder_name=name,
        chosen_slot=payload.chosen_slot,
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(PollResponse).where(
                PollResponse.poll_id == poll.id,
                PollResponse.responder_name == name,
            )
        )
        if existing is not None:
            existing.chosen_slot = payload.chosen_slot
            db.commit()
    return {"detail": "Response recorded"}
