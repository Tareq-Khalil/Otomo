"""Shared FastAPI dependencies and application singletons."""

from __future__ import annotations

from fastapi import Depends, HTTPException, Request, status

from app.auth import AuthenticatedUser, verify_supabase_token
from app.config import Settings, get_settings
from app.engine.rate_limit import SlidingWindowRateLimiter
from app.engine.router import ModelRouter

_router_instance: ModelRouter | None = None
_rate_limiter: SlidingWindowRateLimiter | None = None


def get_model_router(settings: Settings = Depends(get_settings)) -> ModelRouter:
    global _router_instance
    if _router_instance is None:
        _router_instance = ModelRouter(settings)
    return _router_instance


def get_rate_limiter(settings: Settings = Depends(get_settings)) -> SlidingWindowRateLimiter:
    global _rate_limiter
    if _rate_limiter is None:
        _rate_limiter = SlidingWindowRateLimiter(max_requests=settings.otomo_rate_limit_rpm)
    return _rate_limiter


def enforce_rate_limit(
    request: Request,
    user: AuthenticatedUser = Depends(verify_supabase_token),
    limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> AuthenticatedUser:
    allowed, retry_after = limiter.allow(f"user:{user.user_id}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait before sending more requests.",
            headers={"Retry-After": str(retry_after)},
        )
    return user
