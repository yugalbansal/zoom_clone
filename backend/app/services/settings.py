"""Per-user settings: allowlisted keys, types and defaults.

Settings live as JSON on the user row. Every key here is wired to
real behaviour (meeting defaults applied at creation, room policies
seeded from the host's settings, client preferences read by the
meeting room); there are no decorative toggles.
"""

import json

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.user import User

# key -> (type, default). Types: bool, int, str, enum:<values>, emoji_list
SETTING_SPECS: dict[str, tuple[str, object]] = {
    # Meeting defaults applied when this user hosts.
    "waiting_room_default": ("bool", False),
    "passcode_default": ("bool", True),
    "embed_passcode_in_link": ("bool", True),
    "authenticated_only_join": ("bool", False),
    "host_video_default": ("bool", False),
    "participant_video_default": ("bool", False),
    "join_before_host_default": ("bool", False),
    "mute_on_entry_default": ("bool", False),
    "use_pmi_instant": ("bool", False),
    "use_pmi_schedule": ("bool", False),
    "chat_default": ("bool", True),
    "chat_with": ("enum:everyone,host_only", "everyone"),
    "auto_save_chat": ("bool", False),
    "screen_share_who": ("enum:host_only,all", "all"),
    "screen_share_takeover": ("enum:host_only,all", "host_only"),
    "reactions_enabled": ("bool", True),
    "reactions_emoji_set": ("enum:all,selected", "all"),
    "reactions_selected": ("emoji_list", ["👏", "👍", "❤️", "😂", "😮", "🎉"]),
    "allow_removed_rejoin": ("bool", False),
    "rename_self_default": ("bool", True),
    "rename_participants": ("bool", True),
    "feedback_survey": ("bool", True),
    "join_leave_sounds": ("bool", True),
    "breakout_enabled": ("bool", True),
    "breakout_auto_move_default": ("bool", False),
    "breakout_allow_return_default": ("bool", True),
    "breakout_allow_choose_default": ("bool", False),
    "notes_transcription_allowed": ("bool", True),
    "cohost_manage_features": ("bool", True),
    "inactivity_opt_out": ("bool", False),
    # Whiteboard defaults for hosted meetings.
    "whiteboard_share_default": ("bool", False),
    "whiteboard_draw_default": ("bool", False),
    "whiteboard_auto_open": ("bool", False),
    # AI defaults.
    "ai_summary_default": ("bool", True),
    "ai_summary_auto_start": ("bool", False),
    "ai_summary_share": ("enum:host_only,hosts,everyone", "everyone"),
    "ai_questions_default": ("bool", True),
    "ai_questions_who": ("enum:everyone,host_only", "everyone"),
    "ai_participants_can_request": ("bool", True),
    "notes_ai_content": ("bool", True),
    "notes_transcribe": ("bool", True),
    "catch_up_prompt": ("bool", False),
    # Personal in-meeting preferences.
    "reactions_display": ("enum:full,compact,hidden", "full"),
    "hand_chime": ("bool", True),
    "waiting_chime": ("bool", True),
    "captions_default": ("bool", False),
    "hide_non_video_default": ("bool", False),
    "auto_lower_hand": ("bool", True),
    "data_saver": ("bool", False),
    "join_muted": ("bool", False),
    "join_video_off": ("bool", False),
    "mirror_video": ("bool", True),
    "enter_to_send": ("bool", True),
    "blur_when_hidden": ("bool", False),
    # Devices (empty = browser default).
    "camera_id": ("str", ""),
    "mic_id": ("str", ""),
    "speaker_id": ("str", ""),
    # Scheduler.
    "scheduler_default_duration": ("int", 30),
}

REACTION_EMOJIS = ["👏", "👍", "❤️", "😂", "😮", "🎉"]

DEFAULT_SETTINGS = {key: default for key, (_kind, default) in SETTING_SPECS.items()}


def _validate(key: str, value: object) -> object:
    kind, _default = SETTING_SPECS[key]
    if kind == "bool":
        if type(value) is not bool:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{key} must be true or false")
        return value
    if kind == "int":
        if type(value) is not int or not 5 <= value <= 480:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{key} must be a number between 5 and 480")
        return value
    if kind == "str":
        if not isinstance(value, str) or len(value) > 200:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{key} must be short text")
        return value
    if kind.startswith("enum:"):
        allowed = kind.split(":", 1)[1].split(",")
        if value not in allowed:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{key} must be one of: {', '.join(allowed)}")
        return value
    if kind == "emoji_list":
        if (
            not isinstance(value, list)
            or not value
            or any(item not in REACTION_EMOJIS for item in value)
        ):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{key} must be a non-empty list of supported emojis")
        return list(dict.fromkeys(value))
    raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown setting: {key}")


def get_settings(user: User) -> dict:
    """The user's settings merged over the defaults."""
    merged = dict(DEFAULT_SETTINGS)
    raw = getattr(user, "settings_json", "") or ""
    if raw:
        try:
            stored = json.loads(raw)
        except (TypeError, ValueError):
            stored = {}
        if isinstance(stored, dict):
            for key, value in stored.items():
                if key in SETTING_SPECS:
                    merged[key] = value
    return merged


def settings_for_user_id(db: Session, user_id: int) -> dict:
    user = db.get(User, user_id)
    return get_settings(user) if user is not None else dict(DEFAULT_SETTINGS)


def update_settings(db: Session, user: User, changes: dict) -> dict:
    if not isinstance(changes, dict):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Settings must be an object")
    current = get_settings(user)
    for key, value in changes.items():
        if key not in SETTING_SPECS:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown setting: {key}")
        current[key] = _validate(key, value)
    user.settings_json = json.dumps(current)
    db.commit()
    return current
