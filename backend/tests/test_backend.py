"""Tests for Otomo AI Backend engines and API endpoints."""

from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

try:
    import jwt
    from fastapi.testclient import TestClient

    HAS_FASTAPI = True
except ImportError:
    HAS_FASTAPI = False


class TestPurePythonEngines(unittest.TestCase):
    def test_rate_limiter_enforces_limit(self) -> None:
        from app.engine.rate_limit import SlidingWindowRateLimiter

        limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60.0)
        self.assertEqual(limiter.allow("u1")[0], True)
        self.assertEqual(limiter.allow("u1")[0], True)
        allowed, retry_after = limiter.allow("u1")
        self.assertFalse(allowed)
        self.assertGreaterEqual(retry_after, 1)
        self.assertEqual(limiter.allow("u2")[0], True)

    def test_skills_registry_validation_and_confirmation(self) -> None:
        from app.engine.skills import validate_skill_request

        ok, err, _ = validate_skill_request("unknown_shell", {"cmd": "rm -rf /"}, True)
        self.assertFalse(ok)
        self.assertIn("not in the restricted registry", err or "")

        ok, err, meta = validate_skill_request("createTask", {"title": "Study Calculus"}, False)
        self.assertFalse(ok)
        self.assertTrue(meta.get("requires_confirmation"))

        ok, err, _ = validate_skill_request("createTask", {"title": "Study Calculus"}, True)
        self.assertTrue(ok)
        self.assertIsNone(err)


@unittest.skipUnless(HAS_FASTAPI, "fastapi / pyjwt not installed in current Python environment")
class TestFastApiGateway(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["SUPABASE_JWT_SECRET"] = "test-secret-key-at-least-32-bytes-long"
        os.environ["OTOMO_INFERENCE_RUNTIME"] = "unconfigured"
        from app.config import get_settings

        get_settings.cache_clear()
        from app.main import create_app

        self.app = create_app()
        self.client = TestClient(self.app)
        self.token = jwt.encode(
            {"sub": "user-123", "email": "student@ejust.edu.eg", "aud": "authenticated"},
            os.environ["SUPABASE_JWT_SECRET"],
            algorithm="HS256",
        )

    def test_health_reports_honest_unconfigured_inference(self) -> None:
        res = self.client.get("/api/v1/health/")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertFalse(body["inference_available"])
        self.assertEqual(body["inference_status"], "unavailable")

    def test_auth_rejects_missing_or_invalid_token(self) -> None:
        res = self.client.get("/api/v1/auth/me")
        self.assertEqual(res.status_code, 401)

        res_bad = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": "Bearer invalid.jwt.token"},
        )
        self.assertEqual(res_bad.status_code, 401)

    def test_auth_me_derives_identity_from_verified_token(self) -> None:
        res = self.client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {self.token}"},
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["user_id"], "user-123")

    def test_chat_returns_503_when_no_model_runtime_available(self) -> None:
        res = self.client.post(
            "/api/v1/chat/",
            headers={"Authorization": f"Bearer {self.token}"},
            json={
                "messages": [{"role": "user", "content": "Hello Otomo"}],
                "stream": False,
            },
        )
        self.assertEqual(res.status_code, 503)

    def test_chat_streams_sse_with_replaceable_adapter(self) -> None:
        from app.adapters.base import BaseModelAdapter, GenerationRequest, GenerationResponse, StreamDelta
        from app.dependencies import get_model_router
        from app.schemas import ModelStatusResponse, ModelVersionInfo

        class MockOpenSourceAdapter(BaseModelAdapter):
            def version_info(self) -> ModelVersionInfo:
                return ModelVersionInfo(
                    model_id="test-qwen-gguf",
                    display_name="Test Qwen GGUF",
                    runtime="llama_cpp",
                    version="0.1.0",
                    quantization="Q4_K_M",
                )

            async def initialize(self, model_id=None):
                return await self.status()

            async def status(self):
                return ModelStatusResponse(
                    status="ready",
                    available=True,
                    message="Ready",
                    model=self.version_info(),
                )

            async def generate(self, req: GenerationRequest) -> GenerationResponse:
                return GenerationResponse(content="Hello!", finish_reason="stop", model_id="test-qwen-gguf")

            async def stream(self, req: GenerationRequest):
                yield StreamDelta(delta="Konbanwa, ")
                yield StreamDelta(delta="student!", finish_reason="stop", total_tokens=12)

            async def unload(self):
                return await self.status()

        router = get_model_router()
        router.set_adapter(MockOpenSourceAdapter())

        res = self.client.post(
            "/api/v1/chat/",
            headers={"Authorization": f"Bearer {self.token}"},
            json={
                "messages": [{"role": "user", "content": "I prefer concise calculus examples"}],
                "stream": True,
            },
        )
        self.assertEqual(res.status_code, 200)
        self.assertIn("event: delta", res.text)
        self.assertIn("Konbanwa, ", res.text)
        self.assertIn("event: done", res.text)
        self.assertIn("preferences", res.text)


if __name__ == "__main__":
    unittest.main()
