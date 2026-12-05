"""Abstract model adapter interface for Otomo Inference Engine."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import AsyncIterator

from app.schemas import ModelStatusResponse, ModelVersionInfo


@dataclass(frozen=True)
class GenerationRequest:
    messages: list[dict[str, str]]
    model_id: str | None = None
    temperature: float = 0.7
    top_p: float = 0.9
    max_tokens: int = 1024


@dataclass(frozen=True)
class GenerationResponse:
    content: str
    finish_reason: str
    model_id: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


@dataclass(frozen=True)
class StreamDelta:
    delta: str
    finish_reason: str | None = None
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


class ModelUnavailableError(RuntimeError):
    """Raised when the configured inference runtime or model weights are unavailable."""


class BaseModelAdapter(ABC):
    @abstractmethod
    async def initialize(self, model_id: str | None = None) -> ModelStatusResponse:
        """Initialize or verify readiness of the underlying inference runtime."""

    @abstractmethod
    async def status(self) -> ModelStatusResponse:
        """Return honest current runtime and model availability status."""

    @abstractmethod
    async def generate(self, req: GenerationRequest) -> GenerationResponse:
        """Run non-streaming chat completion."""

    @abstractmethod
    def stream(self, req: GenerationRequest) -> AsyncIterator[StreamDelta]:
        """Run streaming chat completion yielding text deltas."""

    @abstractmethod
    async def unload(self) -> ModelStatusResponse:
        """Unload model from memory if supported by the runtime."""

    @abstractmethod
    def version_info(self) -> ModelVersionInfo:
        """Return model metadata and version descriptor."""
