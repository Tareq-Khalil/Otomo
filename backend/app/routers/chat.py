"""Chat completion & SSE streaming v1 router."""

from __future__ import annotations

import json
import time
from typing import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse

from app.adapters.base import GenerationRequest, ModelUnavailableError
from app.auth import AuthenticatedUser
from app.config import Settings, get_settings
from app.dependencies import enforce_rate_limit, get_model_router
from app.engine.context import build_chat_messages
from app.engine.memory import extract_memory_candidates
from app.engine.router import ModelRouter
from app.schemas import ChatRequest
from app.supabase_client import SupabaseUserClient

chat_router = APIRouter(prefix="/api/v1/chat", tags=["chat"])


def _sse_event(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _record_usage(
    settings: Settings,
    user: AuthenticatedUser,
    *,
    conversation_id: str | None,
    model_id: str,
    backend: str,
    prompt_tokens: int,
    completion_tokens: int,
    total_tokens: int,
    latency_ms: int,
    outcome: str,
) -> None:
    sb = SupabaseUserClient(settings, user.access_token)
    if not sb.is_configured:
        return
    try:
        await sb.request(
            "POST",
            "ai_usage",
            json_body={
                "user_id": user.user_id,
                "conversation_id": conversation_id,
                "model_id": model_id,
                "backend": backend,
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": total_tokens,
                "latency_ms": latency_ms,
                "status": outcome,
            },
        )
    except HTTPException:
        # Telemetry must never crash an active chat response
        pass


@chat_router.post("/")
async def chat_completions(
    req: ChatRequest,
    user: AuthenticatedUser = Depends(enforce_rate_limit),
    model_router: ModelRouter = Depends(get_model_router),
    settings: Settings = Depends(get_settings),
):
    adapter = model_router.adapter
    runtime_status = await adapter.status()
    if not runtime_status.available:
        await _record_usage(
            settings,
            user,
            conversation_id=req.conversation_id,
            model_id=runtime_status.model.model_id,
            backend=runtime_status.model.runtime,
            prompt_tokens=0,
            completion_tokens=0,
            total_tokens=0,
            latency_ms=0,
            outcome="unavailable",
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=runtime_status.message,
        )

    compiled_messages = build_chat_messages(req)
    gen_req = GenerationRequest(
        messages=compiled_messages,
        model_id=req.model_id or runtime_status.model.model_id,
        temperature=req.temperature,
        top_p=req.top_p,
        max_tokens=req.max_tokens,
    )
    last_user_text = next((m.content for m in reversed(req.messages) if m.role == "user"), "")
    memory_candidates = [
        {"category": c.category, "content": c.content, "importance": c.importance}
        for c in extract_memory_candidates(last_user_text)
    ]

    if not req.stream:
        started = time.perf_counter()
        try:
            res = await adapter.generate(gen_req)
        except ModelUnavailableError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        latency_ms = int((time.perf_counter() - started) * 1000)
        await _record_usage(
            settings,
            user,
            conversation_id=req.conversation_id,
            model_id=res.model_id,
            backend=runtime_status.model.runtime,
            prompt_tokens=res.prompt_tokens,
            completion_tokens=res.completion_tokens,
            total_tokens=res.total_tokens,
            latency_ms=latency_ms,
            outcome="ok",
        )
        return {
            "content": res.content,
            "finish_reason": res.finish_reason,
            "model": res.model_id,
            "tokens_used": res.total_tokens,
            "memory_candidates": memory_candidates,
        }

    async def event_stream() -> AsyncIterator[str]:
        started = time.perf_counter()
        full_text = ""
        prompt_tokens = 0
        completion_tokens = 0
        total_tokens = 0
        finish_reason = "stop"
        try:
            yield _sse_event(
                "meta",
                {
                    "model": gen_req.model_id,
                    "runtime": runtime_status.model.runtime,
                    "memory_candidates": memory_candidates,
                },
            )
            async for chunk in adapter.stream(gen_req):
                if chunk.delta:
                    full_text += chunk.delta
                    yield _sse_event("delta", {"delta": chunk.delta})
                if chunk.finish_reason:
                    finish_reason = chunk.finish_reason
                if chunk.total_tokens:
                    prompt_tokens = chunk.prompt_tokens
                    completion_tokens = chunk.completion_tokens
                    total_tokens = chunk.total_tokens
            latency_ms = int((time.perf_counter() - started) * 1000)
            await _record_usage(
                settings,
                user,
                conversation_id=req.conversation_id,
                model_id=gen_req.model_id or runtime_status.model.model_id,
                backend=runtime_status.model.runtime,
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                total_tokens=total_tokens,
                latency_ms=latency_ms,
                outcome="ok",
            )
            yield _sse_event(
                "done",
                {
                    "content": full_text,
                    "finish_reason": finish_reason,
                    "tokens_used": total_tokens,
                    "memory_candidates": memory_candidates,
                },
            )
        except ModelUnavailableError as exc:
            yield _sse_event("error", {"message": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
