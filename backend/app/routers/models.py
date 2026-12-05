"""Models lifecycle v1 router."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from app.auth import AuthenticatedUser, verify_supabase_token
from app.dependencies import get_model_router
from app.engine.router import ModelRouter
from app.schemas import ModelInitializeRequest, ModelStatusResponse

models_router = APIRouter(prefix="/api/v1/models", tags=["models"])


@models_router.get("/")
async def list_models(
    _user: AuthenticatedUser = Depends(verify_supabase_token),
    model_router: ModelRouter = Depends(get_model_router),
) -> dict:
    status_info = await model_router.adapter.status()
    return {
        "active": status_info.model_dump(),
        "models": [status_info.model.model_dump()],
    }


@models_router.get("/status", response_model=ModelStatusResponse)
async def model_status(
    _user: AuthenticatedUser = Depends(verify_supabase_token),
    model_router: ModelRouter = Depends(get_model_router),
) -> ModelStatusResponse:
    return await model_router.adapter.status()


@models_router.post("/initialize", response_model=ModelStatusResponse)
async def initialize_model(
    body: ModelInitializeRequest | None = None,
    _user: AuthenticatedUser = Depends(verify_supabase_token),
    model_router: ModelRouter = Depends(get_model_router),
) -> ModelStatusResponse:
    return await model_router.adapter.initialize(body.model_id if body else None)


@models_router.post("/unload", response_model=ModelStatusResponse)
async def unload_model(
    _user: AuthenticatedUser = Depends(verify_supabase_token),
    model_router: ModelRouter = Depends(get_model_router),
) -> ModelStatusResponse:
    return await model_router.adapter.unload()
