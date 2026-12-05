"""Conversations, memory, personality, and skills v1 routers."""

from __future__ import annotations

from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, status

from app.auth import AuthenticatedUser, verify_supabase_token
from app.config import Settings, get_settings
from app.engine.memory import summarize_turns_fallback
from app.engine.personality import PRESET_PERSONALITIES
from app.engine.skills import SKILL_REGISTRY, validate_skill_request
from app.schemas import (
    ConversationCreateRequest,
    ConversationPatchRequest,
    MemoryCreateRequest,
    MemoryPatchRequest,
    PersonalityProfileInput,
    PersonalityProfilePatch,
    SkillExecuteRequest,
)
from app.supabase_client import SupabaseUserClient

conversations_router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])
memory_router = APIRouter(prefix="/api/v1/memory", tags=["memory"])
personality_router = APIRouter(prefix="/api/v1/personality", tags=["personality"])
skills_router = APIRouter(prefix="/api/v1/skills", tags=["skills"])


def _sb(settings: Settings, user: AuthenticatedUser) -> SupabaseUserClient:
    return SupabaseUserClient(settings, user.access_token)


# ─── Conversations ────────────────────────────────────────────────────────────

@conversations_router.get("/")
async def list_conversations(
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    return await _sb(settings, user).request(
        "GET",
        "ai_conversations?deleted_at=is.null&order=updated_at.desc",
    )


@conversations_router.post("/")
async def create_conversation(
    body: ConversationCreateRequest,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "POST",
        "ai_conversations",
        prefer="return=representation",
        json_body={
            "user_id": user.user_id,
            "title": body.title.strip(),
            "personality_id": body.personality_id,
            "model_id": body.model_id,
        },
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@conversations_router.patch("/{conv_id}")
async def patch_conversation(
    conv_id: str,
    body: ConversationPatchRequest,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    payload = body.model_dump(exclude_none=True)
    if not payload:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields to update.")
    rows = await _sb(settings, user).request(
        "PATCH",
        f"ai_conversations?id=eq.{quote(conv_id)}&user_id=eq.{quote(user.user_id)}",
        prefer="return=representation",
        json_body=payload,
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@conversations_router.delete("/{conv_id}")
async def delete_conversation(
    conv_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    await _sb(settings, user).request(
        "DELETE",
        f"ai_conversations?id=eq.{quote(conv_id)}&user_id=eq.{quote(user.user_id)}",
    )
    return {"deleted": True, "id": conv_id}


@conversations_router.get("/{conv_id}/messages")
async def list_conversation_messages(
    conv_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    return await _sb(settings, user).request(
        "GET",
        f"ai_messages?conversation_id=eq.{quote(conv_id)}&order=created_at.asc",
    )


@conversations_router.post("/{conv_id}/summarize")
async def summarize_conversation(
    conv_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    msgs = await _sb(settings, user).request(
        "GET",
        f"ai_messages?conversation_id=eq.{quote(conv_id)}&order=created_at.asc",
    )
    summary = summarize_turns_fallback(msgs if isinstance(msgs, list) else [])
    await _sb(settings, user).request(
        "PATCH",
        f"ai_conversations?id=eq.{quote(conv_id)}&user_id=eq.{quote(user.user_id)}",
        json_body={"summary": summary},
    )
    return {"conversation_id": conv_id, "summary": summary}


# ─── Memory ───────────────────────────────────────────────────────────────────

@memory_router.get("/")
async def list_memories(
    approval_status: str | None = None,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    query = "ai_memories?order=importance.desc,updated_at.desc"
    if approval_status in ("pending", "approved", "rejected"):
        query += f"&approval_status=eq.{approval_status}"
    return await _sb(settings, user).request("GET", query)


@memory_router.post("/")
async def create_memory(
    body: MemoryCreateRequest,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "POST",
        "ai_memories",
        prefer="return=representation",
        json_body={
            "user_id": user.user_id,
            "category": body.category,
            "content": body.content.strip(),
            "importance": body.importance,
            "approval_status": body.approval_status,
            "is_active": body.approval_status == "approved",
            "source_conversation_id": body.source_conversation_id,
        },
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@memory_router.patch("/{mem_id}")
async def update_memory(
    mem_id: str,
    body: MemoryPatchRequest,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    payload = body.model_dump(exclude_none=True)
    if not payload:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields to update.")
    rows = await _sb(settings, user).request(
        "PATCH",
        f"ai_memories?id=eq.{quote(mem_id)}&user_id=eq.{quote(user.user_id)}",
        prefer="return=representation",
        json_body=payload,
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@memory_router.post("/{mem_id}/approve")
async def approve_memory(
    mem_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "PATCH",
        f"ai_memories?id=eq.{quote(mem_id)}&user_id=eq.{quote(user.user_id)}",
        prefer="return=representation",
        json_body={"approval_status": "approved", "is_active": True},
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@memory_router.post("/{mem_id}/reject")
async def reject_memory(
    mem_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "PATCH",
        f"ai_memories?id=eq.{quote(mem_id)}&user_id=eq.{quote(user.user_id)}",
        prefer="return=representation",
        json_body={"approval_status": "rejected", "is_active": False},
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@memory_router.delete("/{mem_id}")
async def delete_memory(
    mem_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    await _sb(settings, user).request(
        "DELETE",
        f"ai_memories?id=eq.{quote(mem_id)}&user_id=eq.{quote(user.user_id)}",
    )
    return {"deleted": True, "id": mem_id}


# ─── Personality ──────────────────────────────────────────────────────────────

@personality_router.get("/presets")
async def get_personality_presets():
    return [p.model_dump() for p in PRESET_PERSONALITIES]


@personality_router.get("/")
async def list_personalities(
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    return await _sb(settings, user).request(
        "GET",
        "ai_personalities?order=is_default.desc,updated_at.desc",
    )


@personality_router.post("/")
async def create_personality(
    body: PersonalityProfileInput,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "POST",
        "ai_personalities",
        prefer="return=representation",
        json_body={"user_id": user.user_id, **body.model_dump()},
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@personality_router.patch("/{profile_id}")
async def update_personality(
    profile_id: str,
    body: PersonalityProfilePatch,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    payload = body.model_dump(exclude_none=True)
    if not payload:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No fields to update.")
    rows = await _sb(settings, user).request(
        "PATCH",
        f"ai_personalities?id=eq.{quote(profile_id)}&user_id=eq.{quote(user.user_id)}",
        prefer="return=representation",
        json_body=payload,
    )
    return rows[0] if isinstance(rows, list) and rows else rows


@personality_router.post("/{profile_id}/duplicate")
async def duplicate_personality(
    profile_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    rows = await _sb(settings, user).request(
        "GET",
        f"ai_personalities?id=eq.{quote(profile_id)}&user_id=eq.{quote(user.user_id)}",
    )
    if not isinstance(rows, list) or not rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Personality profile not found.")
    src = dict(rows[0])
    for key in ("id", "created_at", "updated_at"):
        src.pop(key, None)
    src["name"] = f"{src.get('name', 'Profile')} (Copy)"[:80]
    src["is_default"] = False
    src["user_id"] = user.user_id
    created = await _sb(settings, user).request(
        "POST",
        "ai_personalities",
        prefer="return=representation",
        json_body=src,
    )
    return created[0] if isinstance(created, list) and created else created


@personality_router.delete("/{profile_id}")
async def delete_personality(
    profile_id: str,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    await _sb(settings, user).request(
        "DELETE",
        f"ai_personalities?id=eq.{quote(profile_id)}&user_id=eq.{quote(user.user_id)}",
    )
    return {"deleted": True, "id": profile_id}


# ─── Skills ───────────────────────────────────────────────────────────────────

@skills_router.get("/")
async def list_skills(_user: AuthenticatedUser = Depends(verify_supabase_token)):
    return [
        {
            "name": s.name,
            "description": s.description,
            "requires_confirmation": s.requires_confirmation,
            "required_args": list(s.required_args),
            "allowed_args": list(s.allowed_args),
        }
        for s in SKILL_REGISTRY.values()
    ]


@skills_router.post("/execute")
async def validate_or_execute_skill(
    body: SkillExecuteRequest,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    settings: Settings = Depends(get_settings),
):
    ok, err, meta = validate_skill_request(body.skill_name, body.arguments, body.confirmed)
    if not ok:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT if meta.get("requires_confirmation") else status.HTTP_400_BAD_REQUEST,
            detail=err,
        )

    # Server-side Supabase execution for cloud-persisted skills when configured
    sb = _sb(settings, user)
    if body.skill_name == "saveMemory" and sb.is_configured:
        rows = await sb.request(
            "POST",
            "ai_memories",
            prefer="return=representation",
            json_body={
                "user_id": user.user_id,
                "category": str(body.arguments["category"]),
                "content": str(body.arguments["content"]).strip(),
                "importance": int(body.arguments.get("importance", 3)),
                "approval_status": "approved",
                "is_active": True,
            },
        )
        return {"executed": True, "skill": body.skill_name, "result": rows}

    if body.skill_name == "searchNotes" and sb.is_configured:
        q = quote(f"%{str(body.arguments['query']).strip()}%")
        rows = await sb.request(
            "GET",
            f"ai_documents?or=(title.ilike.{q},content.ilike.{q})&order=updated_at.desc&limit=10",
        )
        return {"executed": True, "skill": body.skill_name, "result": rows}

    return {
        "executed": False,
        "validated": True,
        "skill": body.skill_name,
        "arguments": body.arguments,
        "execution_target": "client_local_store",
    }
