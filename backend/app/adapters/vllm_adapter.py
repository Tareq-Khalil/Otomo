"""Adapters for self-hosted vLLM and Hugging Face open-source model endpoints."""

from __future__ import annotations

import json
from typing import Any, AsyncIterator

import httpx

from app.adapters.base import (
    BaseModelAdapter,
    GenerationRequest,
    GenerationResponse,
    ModelUnavailableError,
    StreamDelta,
)
from app.schemas import ModelStatusResponse, ModelVersionInfo


class OpenSourceEndpointAdapter(BaseModelAdapter):
    """Connects to an open-source vLLM or Hugging Face TGI/Inference endpoint."""

    def __init__(
        self,
        *,
        runtime: str,
        base_url: str,
        model_id: str,
        bearer_token: str = "",
        version: str = "0.1.0-dev",
        quantization: str = "AWQ/FP16",
        timeout_s: float = 90.0,
    ) -> None:
        self._runtime = runtime
        self._base_url = base_url.rstrip("/")
        self._model_id = model_id
        self._bearer_token = bearer_token.strip()
        self._version = version
        self._quantization = quantization
        self._timeout_s = timeout_s

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._bearer_token:
            headers["Authorization"] = f"Bearer {self._bearer_token}"
        return headers

    def version_info(self) -> ModelVersionInfo:
        return ModelVersionInfo(
            model_id=self._model_id,
            display_name=f"{self._model_id} ({self._runtime})",
            runtime=self._runtime,
            version=self._version,
            quantization=self._quantization,
            supports_streaming=True,
            supports_unload=False,
        )

    async def initialize(self, model_id: str | None = None) -> ModelStatusResponse:
        if model_id:
            self._model_id = model_id
        return await self.status()

    async def status(self) -> ModelStatusResponse:
        if not self._base_url:
            return ModelStatusResponse(
                status="unavailable",
                available=False,
                message=f"{self._runtime} endpoint URL is not configured.",
                model=self.version_info(),
            )
        health_paths = ["/health", "/v1/models"]
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                for p in health_paths:
                    res = await client.get(f"{self._base_url}{p}", headers=self._headers())
                    if res.status_code == 200:
                        return ModelStatusResponse(
                            status="ready",
                            available=True,
                            message=f"{self._runtime} endpoint is online.",
                            model=self.version_info(),
                        )
        except httpx.HTTPError as exc:
            return ModelStatusResponse(
                status="unavailable",
                available=False,
                message=f"{self._runtime} endpoint unreachable: {exc}",
                model=self.version_info(),
            )
        return ModelStatusResponse(
            status="unavailable",
            available=False,
            message=f"{self._runtime} endpoint did not report healthy.",
            model=self.version_info(),
        )

    async def generate(self, req: GenerationRequest) -> GenerationResponse:
        if not self._base_url:
            raise ModelUnavailableError(f"{self._runtime} URL is not configured.")
        body: dict[str, Any] = {
            "model": req.model_id or self._model_id,
            "messages": req.messages,
            "temperature": req.temperature,
            "top_p": req.top_p,
            "max_tokens": req.max_tokens,
            "stream": False,
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout_s) as client:
                res = await client.post(
                    f"{self._base_url}/v1/chat/completions",
                    headers=self._headers(),
                    json=body,
                )
        except httpx.HTTPError as exc:
            raise ModelUnavailableError(f"{self._runtime} request failed: {exc}") from exc
        if res.status_code >= 400:
            raise ModelUnavailableError(f"{self._runtime} returned HTTP {res.status_code}")

        data = res.json()
        choice = (data.get("choices") or [{}])[0]
        usage = data.get("usage") or {}
        return GenerationResponse(
            content=str((choice.get("message") or {}).get("content") or ""),
            finish_reason=str(choice.get("finish_reason") or "stop"),
            model_id=str(data.get("model") or req.model_id or self._model_id),
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
        )

    async def stream(self, req: GenerationRequest) -> AsyncIterator[StreamDelta]:
        if not self._base_url:
            raise ModelUnavailableError(f"{self._runtime} URL is not configured.")
        body: dict[str, Any] = {
            "model": req.model_id or self._model_id,
            "messages": req.messages,
            "temperature": req.temperature,
            "top_p": req.top_p,
            "max_tokens": req.max_tokens,
            "stream": True,
        }
        try:
            async with httpx.AsyncClient(timeout=self._timeout_s) as client:
                async with client.stream(
                    "POST",
                    f"{self._base_url}/v1/chat/completions",
                    headers=self._headers(),
                    json=body,
                ) as res:
                    if res.status_code >= 400:
                        raise ModelUnavailableError(f"{self._runtime} stream HTTP {res.status_code}")
                    async for line in res.aiter_lines():
                        trimmed = line.strip()
                        if not trimmed.startswith("data:"):
                            continue
                        payload = trimmed[5:].strip()
                        if payload == "[DONE]":
                            yield StreamDelta(delta="", finish_reason="stop")
                            return
                        try:
                            parsed = json.loads(payload)
                        except json.JSONDecodeError:
                            continue
                        choice = (parsed.get("choices") or [{}])[0]
                        delta = (choice.get("delta") or {}).get("content") or ""
                        finish = choice.get("finish_reason")
                        if delta or finish:
                            yield StreamDelta(delta=str(delta), finish_reason=str(finish) if finish else None)
        except httpx.HTTPError as exc:
            raise ModelUnavailableError(f"{self._runtime} stream failed: {exc}") from exc

    async def unload(self) -> ModelStatusResponse:
        return ModelStatusResponse(
            status="ready" if (await self.status()).available else "unavailable",
            available=False,
            message=f"{self._runtime} remote endpoint does not support client-triggered unloading.",
            model=self.version_info(),
        )
