"""Adapters for llama.cpp (`llama-server` HTTP and optional `llama_cpp` Python GGUF)."""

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


class LlamaCppServerAdapter(BaseModelAdapter):
    """Connects to an independently hosted `llama-server` (llama.cpp) instance."""

    def __init__(
        self,
        base_url: str,
        model_id: str,
        version: str = "0.1.0-dev",
        quantization: str = "Q4_K_M",
        timeout_s: float = 90.0,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._model_id = model_id
        self._version = version
        self._quantization = quantization
        self._timeout_s = timeout_s

    def version_info(self) -> ModelVersionInfo:
        return ModelVersionInfo(
            model_id=self._model_id,
            display_name=f"{self._model_id} (llama.cpp)",
            runtime="llama_cpp",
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
                message="OTOMO_LLAMA_CPP_URL is not configured.",
                model=self.version_info(),
            )
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                res = await client.get(f"{self._base_url}/health")
        except httpx.HTTPError as exc:
            return ModelStatusResponse(
                status="unavailable",
                available=False,
                message=f"llama.cpp server unreachable at {self._base_url}: {exc}",
                model=self.version_info(),
            )

        if res.status_code == 200:
            payload = res.json() if res.content else {}
            state = payload.get("status", "ok")
            if state in ("ok", "no slot available"):
                return ModelStatusResponse(
                    status="ready",
                    available=True,
                    message="llama.cpp inference server is ready.",
                    model=self.version_info(),
                )
            return ModelStatusResponse(
                status="initializing",
                available=False,
                message=f"llama.cpp server status: {state}",
                model=self.version_info(),
            )

        if res.status_code == 503:
            return ModelStatusResponse(
                status="initializing",
                available=False,
                message="llama.cpp server is loading model weights.",
                model=self.version_info(),
            )

        return ModelStatusResponse(
            status="error",
            available=False,
            message=f"llama.cpp health check returned HTTP {res.status_code}.",
            model=self.version_info(),
        )

    async def generate(self, req: GenerationRequest) -> GenerationResponse:
        if not self._base_url:
            raise ModelUnavailableError("llama.cpp server URL is not configured.")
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
                res = await client.post(f"{self._base_url}/v1/chat/completions", json=body)
        except httpx.HTTPError as exc:
            raise ModelUnavailableError(f"llama.cpp inference failed: {exc}") from exc

        if res.status_code >= 400:
            raise ModelUnavailableError(f"llama.cpp server returned HTTP {res.status_code}: {res.text[:200]}")

        data = res.json()
        choice = (data.get("choices") or [{}])[0]
        msg = choice.get("message") or {}
        usage = data.get("usage") or {}
        return GenerationResponse(
            content=str(msg.get("content") or ""),
            finish_reason=str(choice.get("finish_reason") or "stop"),
            model_id=str(data.get("model") or req.model_id or self._model_id),
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
        )

    async def stream(self, req: GenerationRequest) -> AsyncIterator[StreamDelta]:
        if not self._base_url:
            raise ModelUnavailableError("llama.cpp server URL is not configured.")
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
                async with client.stream("POST", f"{self._base_url}/v1/chat/completions", json=body) as res:
                    if res.status_code >= 400:
                        text = await res.aread()
                        raise ModelUnavailableError(f"llama.cpp stream HTTP {res.status_code}: {text.decode('utf-8', 'ignore')[:200]}")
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
                        usage = parsed.get("usage") or {}
                        if delta or finish:
                            yield StreamDelta(
                                delta=str(delta),
                                finish_reason=str(finish) if finish else None,
                                prompt_tokens=int(usage.get("prompt_tokens") or 0),
                                completion_tokens=int(usage.get("completion_tokens") or 0),
                                total_tokens=int(usage.get("total_tokens") or 0),
                            )
        except httpx.HTTPError as exc:
            raise ModelUnavailableError(f"llama.cpp stream connection failed: {exc}") from exc

    async def unload(self) -> ModelStatusResponse:
        return ModelStatusResponse(
            status="ready" if (await self.status()).available else "unavailable",
            available=False,
            message="Remote llama-server manages its own process lifecycle; remote unload is not supported.",
            model=self.version_info(),
        )


class LlamaCppLocalAdapter(BaseModelAdapter):
    """In-process GGUF adapter via optional `llama-cpp-python` dependency."""

    def __init__(
        self,
        model_path: str,
        model_id: str,
        version: str = "0.1.0-dev",
        quantization: str = "Q4_K_M",
    ) -> None:
        self._model_path = model_path
        self._model_id = model_id
        self._version = version
        self._quantization = quantization
        self._llm: Any = None
        self._last_error: str | None = None

    def version_info(self) -> ModelVersionInfo:
        return ModelVersionInfo(
            model_id=self._model_id,
            display_name=f"{self._model_id} (Local GGUF)",
            runtime="llama_cpp_local",
            version=self._version,
            quantization=self._quantization,
            supports_streaming=True,
            supports_unload=True,
        )

    async def initialize(self, model_id: str | None = None) -> ModelStatusResponse:
        if model_id:
            self._model_id = model_id
        if not self._model_path:
            self._last_error = "OTOMO_LLAMA_MODEL_PATH is not set."
            return await self.status()
        try:
            from llama_cpp import Llama  # type: ignore[import-not-found]
        except ImportError:
            self._last_error = "llama-cpp-python is not installed on this server."
            return await self.status()

        try:
            self._llm = Llama(model_path=self._model_path, n_ctx=4096)
            self._last_error = None
        except Exception as exc:  # noqa: BLE001
            self._llm = None
            self._last_error = str(exc)
        return await self.status()

    async def status(self) -> ModelStatusResponse:
        if self._llm is not None:
            return ModelStatusResponse(
                status="ready",
                available=True,
                message="Local GGUF model loaded in memory.",
                model=self.version_info(),
            )
        if self._last_error:
            return ModelStatusResponse(
                status="unavailable",
                available=False,
                message=self._last_error,
                model=self.version_info(),
            )
        return ModelStatusResponse(
            status="uninitialized",
            available=False,
            message="Local GGUF model has not been initialized yet.",
            model=self.version_info(),
        )

    async def generate(self, req: GenerationRequest) -> GenerationResponse:
        if self._llm is None:
            raise ModelUnavailableError(self._last_error or "Local GGUF model not initialized.")
        out = self._llm.create_chat_completion(
            messages=req.messages,
            temperature=req.temperature,
            top_p=req.top_p,
            max_tokens=req.max_tokens,
            stream=False,
        )
        choice = (out.get("choices") or [{}])[0]
        usage = out.get("usage") or {}
        return GenerationResponse(
            content=str((choice.get("message") or {}).get("content") or ""),
            finish_reason=str(choice.get("finish_reason") or "stop"),
            model_id=self._model_id,
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            completion_tokens=int(usage.get("completion_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
        )

    async def stream(self, req: GenerationRequest) -> AsyncIterator[StreamDelta]:
        if self._llm is None:
            raise ModelUnavailableError(self._last_error or "Local GGUF model not initialized.")
        stream = self._llm.create_chat_completion(
            messages=req.messages,
            temperature=req.temperature,
            top_p=req.top_p,
            max_tokens=req.max_tokens,
            stream=True,
        )
        for chunk in stream:
            choice = (chunk.get("choices") or [{}])[0]
            delta = (choice.get("delta") or {}).get("content") or ""
            finish = choice.get("finish_reason")
            if delta or finish:
                yield StreamDelta(delta=str(delta), finish_reason=str(finish) if finish else None)

    async def unload(self) -> ModelStatusResponse:
        self._llm = None
        return ModelStatusResponse(
            status="unloaded",
            available=False,
            message="Local GGUF model unloaded from memory.",
            model=self.version_info(),
        )
