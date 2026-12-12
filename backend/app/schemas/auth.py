import re
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, field_validator

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Names are stripped before the length check, so "   " cannot pass as a
# one-character name and then be stored blank.
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class SignupRequest(BaseModel):
    name: Name
    email: str = Field(max_length=255)
    # bcrypt caps at 72 bytes; reject longer passwords instead of truncating.
    password: str = Field(min_length=10, max_length=72)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not EMAIL_PATTERN.match(value):
            raise ValueError("Enter a valid email address")
        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        if not any(ch.isalpha() for ch in value) or not any(ch.isdigit() for ch in value):
            raise ValueError("Password must contain at least one letter and one number")
        return value


class LoginRequest(BaseModel):
    email: str = Field(max_length=255)
    password: str = Field(min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def normalise_email(cls, value: str) -> str:
        return value.strip().lower()


class UserResponse(BaseModel):
    id: int
    name: str
    email: str
    is_demo: bool = False
    phone: str = ""
    timezone: str = "Asia/Kolkata"
    language: str = "English"
    personal_meeting_code: str = ""
    personal_meeting_formatted: str = ""
    # Returned only by sign-in endpoints so the SPA can send it as a Bearer
    # header when the browser blocks the cross-site session cookie.
    access_token: str | None = None

    model_config = {"from_attributes": True}


class UpdateProfileRequest(BaseModel):
    name: Name | None = None
    phone: str | None = Field(default=None, max_length=32)
    timezone: str | None = Field(default=None, max_length=64)
    language: str | None = Field(default=None, max_length=64)
