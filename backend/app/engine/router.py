"""Model Router — resolves and manages independent inference adapters."""

from __future__ import annotations

from app.adapters import (
    BaseModelAdapter,
    LlamaCppLocalAdapter,
    LlamaCppServerAdapter,
    OpenSourceEndpointAdapter,
)
from app.config import Settings
from app.schemas import ModelStatusResponse, ModelVersionInfo


class UnconfiguredAdapter(BaseModelAdapter):
    """Honest adapter when no inference runtime is configured yet."""

    def __init__(self, model_id: str, version: str, quantization: str) -> None:
        self._model_id = model_id
        self._version = version
        self._quantization = quantization

    def version_info(self) -> ModelVersionInfo:
        return ModelVersionInfo(
            model_id=self._model_id,
            display_name="No Inference Runtime Configured",
            runtime="unconfigured",
            version=self._version,
            quantization=self._quantization,
            supports_streaming=False,
            supports_unload=False,
        )

    async def initialize(self, model_id: str | None = None) -> ModelStatusResponse:
        return await self.status()

    async def status(self) -> ModelStatusResponse:
        return ModelStatusResponse(
            status="unavailable",
            available=False,
            message=(
                "No inference runtime is configured. Start a llama.cpp server, "
                "configure vLLM / HF open-source endpoint, or use local browser mode."
            ),
            model=self.version_info(),
        )

    async def generate(self, req):  # type: ignore[override]
        from app.adapters.base import ModelUnavailableError

        raise ModelUnavailableError((await self.status()).message)

    async def stream(self, req):  # type: ignore[override]
        from app.adapters.base import ModelUnavailableError

        raise ModelUnavailableError((await self.status()).message)
        yield  # pragma: no cover

    async def unload(self) -> ModelStatusResponse:
        return await self.status()


class ModelRouter:
    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._adapter = self._build_adapter(settings)

    @staticmethod
    def _build_adapter(settings: Settings) -> BaseModelAdapter:
        runtime = settings.otomo_inference_runtime.strip().lower()
        if runtime == "llama_cpp_server":
            return LlamaCppServerAdapter(
                base_url=settings.otomo_llama_cpp_url,
                model_id=settings.otomo_model_id,
                version=settings.otomo_model_version,
                quantization=settings.otomo_model_quantization,
                timeout_s=settings.otomo_request_timeout_s,
            )
        if runtime == "llama_cpp_local":
            return LlamaCppLocalAdapter(
                model_path=settings.otomo_llama_model_path,
                model_id=settings.otomo_model_id,
                version=settings.otomo_model_version,
                quantization=settings.otomo_model_quantization,
            )
        if runtime == "vllm":
            return OpenSourceEndpointAdapter(
                runtime="vllm",
                base_url=settings.otomo_vllm_url,
                model_id=settings.otomo_model_id,
                version=settings.otomo_model_version,
                quantization=settings.otomo_model_quantization,
                timeout_s=settings.otomo_request_timeout_s,
            )
        if runtime == "hf_inference":
            return OpenSourceEndpointAdapter(
                runtime="hf_inference",
                base_url=settings.otomo_hf_endpoint_url,
                model_id=settings.otomo_model_id,
                bearer_token=settings.otomo_hf_token,
                version=settings.otomo_model_version,
                quantization=settings.otomo_model_quantization,
                timeout_s=settings.otomo_request_timeout_s,
            )
        return UnconfiguredAdapter(
            model_id=settings.otomo_model_id,
            version=settings.otomo_model_version,
            quantization=settings.otomo_model_quantization,
        )

    @property
    def adapter(self) -> BaseModelAdapter:
        return self._adapter

    def set_adapter(self, adapter: BaseModelAdapter) -> None:
        """Allow swapping adapters cleanly at runtime or in tests."""
        self._adapter = adapter
