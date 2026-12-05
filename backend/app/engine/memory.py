"""Memory Engine — candidate extraction (approval-gated) and conversation summaries."""

from __future__ import annotations

from dataclasses import dataclass

from app.schemas import MemoryCategory


@dataclass(frozen=True)
class MemoryCandidate:
    category: MemoryCategory
    content: str
    importance: int


def extract_memory_candidates(user_message: str) -> list[MemoryCandidate]:
    """Extract candidate memories for explicit user approval (never auto-approved)."""
    text = user_message.strip()
    lower = text.lower()
    candidates: list[MemoryCandidate] = []

    if any(k in lower for k in ("i prefer", "i learn better", "explain it like", "i like learning")):
        candidates.append(
            MemoryCandidate(
                category="preferences",
                content=f'Study preference: "{text[:220]}"',
                importance=3,
            )
        )
    if any(k in lower for k in ("my major is", "i am studying", "i'm studying", "my faculty is")):
        candidates.append(
            MemoryCandidate(
                category="profile",
                content=f'Academic profile: "{text[:220]}"',
                importance=4,
            )
        )
    if any(k in lower for k in ("my goal is", "i plan to", "i want to achieve", "working towards")):
        candidates.append(
            MemoryCandidate(
                category="goals",
                content=f'Goal: "{text[:220]}"',
                importance=4,
            )
        )
    if any(k in lower for k in ("my project", "i'm building", "i am building", "working on a project")):
        candidates.append(
            MemoryCandidate(
                category="projects",
                content=f'Project: "{text[:220]}"',
                importance=3,
            )
        )
    if any(k in lower for k in ("remember that", "please remember", "don't forget")):
        candidates.append(
            MemoryCandidate(
                category="important_facts",
                content=text[:280],
                importance=5,
            )
        )

    return candidates


def summarize_turns_fallback(messages: list[dict[str, str]]) -> str:
    """Deterministic fallback summary when no model runtime is available."""
    user_turns = [m.get("content", "").strip() for m in messages if m.get("role") == "user" and m.get("content")]
    if not user_turns:
        return "Empty conversation."
    preview = "; ".join(t[:90] for t in user_turns[:4])
    return f"Discussed ({len(user_turns)} user turns): {preview}"
