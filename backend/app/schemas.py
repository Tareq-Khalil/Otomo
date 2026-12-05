"""Strict Pydantic v2 request/response contracts for Otomo AI API v1."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


# ─── Model & Adapter Contracts ────────────────────────────────────────────────

RuntimeStatus = Literal[
    "uninitialized",
    "initializing",
    "ready",
    "unavailable",
    "unloaded",
    "error",
]


class ModelVersionInfo(BaseModel):
    model_id: str
    display_name: str
    runtime: str
    version: str
    quantization: str
    supports_streaming: bool = True
    supports_unload: bool = False


class ModelStatusResponse(BaseModel):
    status: RuntimeStatus
    available: bool
    message: str
    model: ModelVersionInfo


class ModelInitializeRequest(BaseModel):
    model_id: str | None = None


# ─── Personality Contracts ────────────────────────────────────────────────────

PersonalityMode = Literal["casual", "study", "professional", "custom"]
ResponseLength = Literal["concise", "balanced", "detailed"]
EmojiUsage = Literal["none", "minimal", "moderate", "expressive"]


class PersonalityProfileInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    mode: PersonalityMode = "casual"
    character_description: str = Field(default="", max_length=500)
    personality_traits: list[str] = Field(default_factory=list, max_length=12)
    communication_style: str = Field(default="natural, composed, encouraging", max_length=300)
    formality: int = Field(default=45, ge=0, le=100)
    humor: int = Field(default=40, ge=0, le=100)
    friendliness: int = Field(default=85, ge=0, le=100)
    proactiveness: int = Field(default=65, ge=0, le=100)
    response_length: ResponseLength = "balanced"
    emoji_usage: EmojiUsage = "minimal"
    language_preferences: str = Field(default="en", max_length=32)
    system_instructions: str = Field(default="", max_length=4000)
    is_default: bool = False


class PersonalityProfilePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    mode: PersonalityMode | None = None
    character_description: str | None = Field(default=None, max_length=500)
    personality_traits: list[str] | None = Field(default=None, max_length=12)
    communication_style: str | None = Field(default=None, max_length=300)
    formality: int | None = Field(default=None, ge=0, le=100)
    humor: int | None = Field(default=None, ge=0, le=100)
    friendliness: int | None = Field(default=None, ge=0, le=100)
    proactiveness: int | None = Field(default=None, ge=0, le=100)
    response_length: ResponseLength | None = None
    emoji_usage: EmojiUsage | None = None
    language_preferences: str | None = Field(default=None, max_length=32)
    system_instructions: str | None = Field(default=None, max_length=4000)
    is_default: bool | None = None


# ─── Memory Contracts ─────────────────────────────────────────────────────────

MemoryCategory = Literal[
    "profile",
    "preferences",
    "projects",
    "goals",
    "important_facts",
    "conversation_summaries",
]
ApprovalStatus = Literal["pending", "approved", "rejected"]


class MemoryCreateRequest(BaseModel):
    category: MemoryCategory
    content: str = Field(min_length=1, max_length=2000)
    importance: int = Field(default=3, ge=1, le=5)
    approval_status: ApprovalStatus = "approved"
    source_conversation_id: str | None = None


class MemoryPatchRequest(BaseModel):
    category: MemoryCategory | None = None
    content: str | None = Field(default=None, min_length=1, max_length=2000)
    importance: int | None = Field(default=None, ge=1, le=5)
    is_active: bool | None = None
    approval_status: ApprovalStatus | None = None


# ─── Conversation Contracts ───────────────────────────────────────────────────

class ConversationCreateRequest(BaseModel):
    title: str = Field(default="New Chat", min_length=1, max_length=160)
    personality_id: str | None = None
    model_id: str | None = None


class ConversationPatchRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    pinned: bool | None = None
    summary: str | None = Field(default=None, max_length=2000)


# ─── Chat Contracts ───────────────────────────────────────────────────────────

class ChatTurn(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str = Field(min_length=1, max_length=16000)


class StudentContextPayload(BaseModel):
    name: str | None = Field(default=None, max_length=80)
    username: str | None = Field(default=None, max_length=40)
    faculty: str | None = Field(default=None, max_length=32)
    level: int | None = Field(default=None, ge=0, le=10)
    live_app_context: str | None = Field(default=None, max_length=6000)


class ChatRequest(BaseModel):
    conversation_id: str | None = None
    messages: list[ChatTurn] = Field(min_length=1, max_length=40)
    personality_id: str | None = None
    personality: PersonalityProfileInput | None = None
    memories: list[str] = Field(default_factory=list, max_length=20)
    student_context: StudentContextPayload | None = None
    enabled_skills: list[str] = Field(default_factory=list, max_length=20)
    model_id: str | None = None
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    top_p: float = Field(default=0.9, ge=0.0, le=1.0)
    max_tokens: int = Field(default=1024, ge=32, le=4096)
    stream: bool = True


# ─── Skills Contracts ─────────────────────────────────────────────────────────

class SkillExecuteRequest(BaseModel):
    skill_name: str = Field(min_length=1, max_length=64)
    arguments: dict[str, Any] = Field(default_factory=dict)
    confirmed: bool = False
