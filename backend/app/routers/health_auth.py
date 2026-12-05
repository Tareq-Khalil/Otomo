"""Health & auth v1 routers."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.auth import AuthenticatedUser, verify_supabase_token
from app.dependencies import get_model_router
from app.engine.router import ModelRouter

health_router = APIRouter(prefix="/api/v1/health", tags=["health"])
auth_router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@health_router.get("/")
async def health_check(model_router: ModelRouter = Depends(get_model_router)) -> dict:
    model_status = await model_router.adapter.status()
    return {
        "service": "otomo-ai-backend",
        "status": "ok",
        "inference_available": model_status.available,
        "inference_status": model_status.status,
        "inference_message": model_status.message,
        "model": model_status.model.model_dump(),
    }


@auth_router.get("/me")
async def auth_me(user: AuthenticatedUser = Depends(verify_supabase_token)) -> dict:
    return {
        "authenticated": True,
        "user_id": user.user_id,
        "email": user.email,
    }
