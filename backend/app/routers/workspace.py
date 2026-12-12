"""Workplace chat + contacts, persisted per user.

The chat page previously kept one shared in-memory array for every thread.
Here each conversation belongs to its owner; the other party is addressed
by the name/email typed in the existing "New chat" form. Messages are the
owner's own sent log (sender="me") — there is no second-party inbox in
this clone, which matches the single-user workspace shell.
"""

import re
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, StringConstraints, field_validator
from typing import Annotated
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.ratelimit import check_rate_limit
from app.core.security import get_account_user
from app.db.database import get_db
from app.models.user import User
from app.models.workspace import ChatConversation, ChatMessageRow, Contact

router = APIRouter(prefix="/api/workspace", tags=["workspace"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

Name120 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


def _clean_name(value: str) -> str:
    cleaned = "".join(ch if ch >= " " and ch != "\x7f" else " " for ch in value or "")
    return re.sub(r"\s+", " ", cleaned).strip()


class ContactRequest(BaseModel):
    name: Name120
    email: str = Field(min_length=3, max_length=255)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        return _clean_name(value)


class ContactResponse(BaseModel):
    id: int
    name: str
    email: str
    starred: bool = False

    model_config = {"from_attributes": True}


class ChatStartRequest(BaseModel):
    peer_name: Name120

    @field_validator("peer_name")
    @classmethod
    def clean_peer_name(cls, value: str) -> str:
        return _clean_name(value)
    peer_email: str = Field(default="", max_length=255)


class ChatMessageRequest(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class ChatMessageResponse(BaseModel):
    id: int
    sender: str
    text: str
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationResponse(BaseModel):
    id: int
    peer_name: str
    peer_email: str = ""
    starred: bool = False
    last_message: str = ""
    messages: list[ChatMessageResponse] = []


def _owned_conversation(db: Session, user: User, conversation_id: int) -> ChatConversation:
    conversation = db.scalar(
        select(ChatConversation)
        .options(joinedload(ChatConversation.messages))
        .where(
            ChatConversation.id == conversation_id,
            ChatConversation.user_id == user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return conversation


@router.get("/contacts", response_model=list[ContactResponse])
def list_contacts(db: Session = Depends(get_db), current_user: User = Depends(get_account_user)):
    rows = db.scalars(
        select(Contact).where(Contact.user_id == current_user.id).order_by(Contact.name)
    ).all()
    return [
        ContactResponse(id=c.id, name=c.name, email=c.email, starred=bool(c.starred))
        for c in rows
    ]


@router.post("/contacts", response_model=ContactResponse, status_code=status.HTTP_201_CREATED)
def add_contact(
    payload: ContactRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "workspace_write", current_user.email)
    name = payload.name.strip()
    email = payload.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter a valid email address")
    existing = db.scalar(
        select(Contact).where(
            Contact.user_id == current_user.id, Contact.email == email
        )
    )
    if existing is not None:
        return ContactResponse(
            id=existing.id, name=existing.name, email=existing.email, starred=bool(existing.starred)
        )
    contact = Contact(user_id=current_user.id, name=name[:120], email=email)
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return ContactResponse(
        id=contact.id, name=contact.name, email=contact.email, starred=bool(contact.starred)
    )


@router.delete("/contacts/{contact_id}")
def delete_contact(
    contact_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    contact = db.scalar(
        select(Contact).where(
            Contact.id == contact_id, Contact.user_id == current_user.id
        )
    )
    if contact is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Contact not found")
    db.delete(contact)
    db.commit()
    return {"detail": "Contact deleted"}


@router.get("/chats", response_model=list[ConversationResponse])
def list_chats(db: Session = Depends(get_db), current_user: User = Depends(get_account_user)):
    rows = db.scalars(
        select(ChatConversation)
        .options(joinedload(ChatConversation.messages))
        .where(ChatConversation.user_id == current_user.id)
        .order_by(ChatConversation.created_at.desc())
    ).unique().all()
    out: list[ConversationResponse] = []
    for conv in rows:
        messages = [
            ChatMessageResponse(
                id=m.id, sender=m.sender, text=m.text, created_at=m.created_at
            )
            for m in conv.messages
        ]
        out.append(
            ConversationResponse(
                id=conv.id,
                peer_name=conv.peer_name,
                peer_email=conv.peer_email or "",
                starred=False,
                last_message=messages[-1].text if messages else "",
                messages=messages,
            )
        )
    return out


@router.post("/chats", response_model=ConversationResponse, status_code=status.HTTP_201_CREATED)
def start_chat(
    payload: ChatStartRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    """Find-or-create the thread for a peer name/email pair."""
    check_rate_limit(request, "workspace_write", current_user.email)
    peer_name = payload.peer_name.strip()[:120]
    peer_email = payload.peer_email.strip().lower()
    if EMAIL_RE.match(peer_name) and not peer_email:
        peer_email = peer_name.lower()
    existing = db.scalar(
        select(ChatConversation).where(
            ChatConversation.user_id == current_user.id,
            ChatConversation.peer_name == peer_name,
        )
    )
    if existing is not None:
        return ConversationResponse(
            id=existing.id, peer_name=existing.peer_name, peer_email=existing.peer_email or ""
        )
    conv = ChatConversation(
        user_id=current_user.id, peer_name=peer_name, peer_email=peer_email
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return ConversationResponse(
        id=conv.id, peer_name=conv.peer_name, peer_email=conv.peer_email or ""
    )


@router.post("/chats/{conversation_id}/messages", response_model=ChatMessageResponse, status_code=status.HTTP_201_CREATED)
def send_chat_message(
    conversation_id: int,
    payload: ChatMessageRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_account_user),
):
    check_rate_limit(request, "workspace_write", current_user.email)
    conversation = _owned_conversation(db, current_user, conversation_id)
    text = payload.text.strip()
    if not text:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Message cannot be empty")
    row = ChatMessageRow(conversation_id=conversation.id, sender="me", text=text[:2000])
    db.add(row)
    db.commit()
    db.refresh(row)
    return ChatMessageResponse(
        id=row.id, sender=row.sender, text=row.text, created_at=row.created_at
    )
