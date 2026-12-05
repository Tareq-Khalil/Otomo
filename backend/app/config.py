"""Environment-driven settings for the Otomo AI Backend."""

from __future__ import annotations

from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    otomo_env: str = "development"
    otomo_gateway_host: str = "0.0.0.0"
    otomo_gateway_port: int = 8000
    otomo_allowed_origins: str = "http://localhost:5173,https://ejust-otomo.vercel.app"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_jwt_secret: str = ""

    # Runtime: llama_cpp_server | llama_cpp_local | vllm | hf_inference | unconfigured
    otomo_inference_runtime: str = "llama_cpp_server"
    otomo_llama_cpp_url: str = "http://127.0.0.1:8080"
    otomo_llama_model_path: str = ""
    otomo_vllm_url: str = ""
    otomo_hf_endpoint_url: str = ""
    otomo_hf_token: str = ""

    otomo_model_id: str = "Qwen/Qwen2.5-1.5B-Instruct"
    otomo_model_version: str = "0.1.0-dev"
    otomo_model_quantization: str = "Q4_K_M"
    otomo_request_timeout_s: float = Field(default=90.0, ge=5.0, le=300.0)
    otomo_rate_limit_rpm: int = Field(default=30, ge=1, le=600)

    @property
    def allowed_origins_list(self) -> list[str]:
        return [o.strip() for o in self.otomo_allowed_origins.split(",") if o.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
