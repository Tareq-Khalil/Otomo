"""Lightweight async PostgREST client for Supabase using caller's verified JWT.

This preserves Row Level Security for every user action and never uses or
requires the Supabase service_role key.
"""

from __future__ import annotations

from typing import Any
import httpx
from fastapi import HTTPException, status

from app.config import Settings


class SupabaseUserClient:
    def __init__(self, settings: Settings, access_token: str) -> None:
        self._url = settings.supabase_url.rstrip("/")
        self._anon_key = settings.supabase_anon_key
        self._token = access_token

    @property
    def is_configured(self) -> bool:
        return bool(self._url and self._anon_key)

    def _ensure_configured(self) -> None:
        if not self.is_configured:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Supabase URL / anon key are not configured on the backend.",
            )

    def _headers(self, prefer: str | None = None) -> dict[str, str]:
        headers = {
            "apikey": self._anon_key,
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
        }
        if prefer:
            headers["Prefer"] = prefer
        return headers

    async def request(
        self,
        method: str,
        path: str,
        *,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        self._ensure_configured()
        target = f"{self._url}/rest/v1/{path.lstrip('/')}"
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.request(
                    method,
                    target,
                    headers=self._headers(prefer),
                    json=json_body,
                )
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Supabase request failed: {exc}",
            ) from exc

        if resp.status_code >= 400:
            detail: str
            try:
                err_json = resp.json()
                detail = err_json.get("message") or err_json.get("hint") or f"Supabase HTTP {resp.status_code}"
            except ValueError:
                detail = f"Supabase HTTP {resp.status_code}"
            raise HTTPException(status_code=resp.status_code, detail=detail)

        if not resp.content:
            return None
        return resp.json()
