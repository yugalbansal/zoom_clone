"""Account-level endpoints: settings and personal data controls."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import get_account_user, get_current_user
from app.db.database import get_db
from app.models.meeting import Meeting
from app.models.meeting_notes import MeetingFeedback, MeetingNote
from app.models.user import User
from app.services import settings as settings_service
from app.services import turn_usage

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("/me/settings")
def read_settings(current_user: User = Depends(get_current_user)):
    return {"settings": settings_service.get_settings(current_user)}


@router.put("/me/settings")
def write_settings(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    changes = payload.get("settings", payload)
    return {"settings": settings_service.update_settings(db, current_user, changes)}


@router.get("/me/data-summary")
def data_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    """What this account has stored, for the Data & Storage section."""
    notes = db.scalar(
        select(func.count()).select_from(MeetingNote).where(MeetingNote.user_id == current_user.id)
    )
    feedback = db.scalar(
        select(func.count())
        .select_from(MeetingFeedback)
        .where(MeetingFeedback.user_id == current_user.id)
    )
    hosted = db.scalar(
        select(func.count()).select_from(Meeting).where(Meeting.host_id == current_user.id)
    )
    usage = turn_usage.usage_summary(db)
    return {
        "notes": notes or 0,
        "feedback": feedback or 0,
        "meetings_hosted": hosted or 0,
        "relay_gb_this_month": usage["relay_gb"],
    }


@router.get("/me/export")
def export_data(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    """Download everything stored for this account as JSON."""
    notes = db.scalars(select(MeetingNote).where(MeetingNote.user_id == current_user.id))
    meetings = db.scalars(select(Meeting).where(Meeting.host_id == current_user.id))
    return {
        "profile": {
            "name": current_user.name,
            "email": current_user.email,
            "timezone": current_user.timezone,
            "language": current_user.language,
        },
        "settings": settings_service.get_settings(current_user),
        "meetings_hosted": [
            {
                "meeting_code": meeting.meeting_code,
                "title": meeting.title,
                "type": meeting.type,
                "status": meeting.status,
                "start_time": meeting.start_time.isoformat(),
            }
            for meeting in meetings
        ],
        "notes": [
            {
                "meeting_id": note.meeting_id,
                "content": note.content,
                "transcript": note.transcript,
                "updated_at": note.updated_at.isoformat(),
            }
            for note in notes
        ],
    }


@router.delete("/me/notes")
def delete_my_notes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    """Delete every note and transcript stored for this account."""
    deleted = 0
    for note in db.scalars(select(MeetingNote).where(MeetingNote.user_id == current_user.id)):
        db.delete(note)
        deleted += 1
    db.commit()
    return {"deleted": deleted}
