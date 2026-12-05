"""FastAPI entrypoint for the independent Otomo-chan AI Backend."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers.chat import chat_router
from app.routers.health_auth import auth_router, health_router
from app.routers.models import models_router
from app.routers.resources import (
    conversations_router,
    memory_router,
    personality_router,
    skills_router,
)


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Otomo-chan Independent AI Gateway",
        version="0.1.0",
        description="Model-agnostic, privacy-first personal AI backend for Otomo.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(models_router)
    app.include_router(chat_router)
    app.include_router(conversations_router)
    app.include_router(memory_router)
    app.include_router(personality_router)
    app.include_router(skills_router)
    return app


app = create_app()
