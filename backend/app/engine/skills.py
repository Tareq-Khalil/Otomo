"""Restricted Skills Dispatcher — validated, safe capability registry."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class SkillSpec:
    name: str
    description: str
    requires_confirmation: bool
    required_args: tuple[str, ...]
    allowed_args: tuple[str, ...]


SKILL_REGISTRY: dict[str, SkillSpec] = {
    "createTask": SkillSpec(
        name="createTask",
        description="Create a new student task in Otomo.",
        requires_confirmation=True,
        required_args=("title",),
        allowed_args=("title", "dueDate", "priority", "category", "notes"),
    ),
    "getTasks": SkillSpec(
        name="getTasks",
        description="Read the student's tasks filtered by status.",
        requires_confirmation=False,
        required_args=(),
        allowed_args=("status",),
    ),
    "updateTask": SkillSpec(
        name="updateTask",
        description="Update an existing task's status, priority, or due date.",
        requires_confirmation=True,
        required_args=("taskId",),
        allowed_args=("taskId", "status", "priority", "dueDate", "title"),
    ),
    "getSchedule": SkillSpec(
        name="getSchedule",
        description="Read the student's class timetable, personal events, and exams.",
        requires_confirmation=False,
        required_args=(),
        allowed_args=("day",),
    ),
    "getCourses": SkillSpec(
        name="getCourses",
        description="List the student's enrolled/available courses for their faculty and level.",
        requires_confirmation=False,
        required_args=(),
        allowed_args=(),
    ),
    "createStudySession": SkillSpec(
        name="createStudySession",
        description="Schedule or start a Pomodoro focus study session for a course.",
        requires_confirmation=True,
        required_args=("subject",),
        allowed_args=("subject", "durationMinutes"),
    ),
    "searchNotes": SkillSpec(
        name="searchNotes",
        description="Search the student's saved study notes and university documents.",
        requires_confirmation=False,
        required_args=("query",),
        allowed_args=("query", "courseCode"),
    ),
    "saveMemory": SkillSpec(
        name="saveMemory",
        description="Propose a long-term memory item for explicit user approval.",
        requires_confirmation=True,
        required_args=("category", "content"),
        allowed_args=("category", "content", "importance"),
    ),
}


def format_skills_for_prompt(enabled_skills: list[str]) -> str:
    specs = [SKILL_REGISTRY[name] for name in enabled_skills if name in SKILL_REGISTRY]
    if not specs:
        return ""
    lines = ["--- Allowed Otomo Skills ---"]
    for spec in specs:
        confirm_note = " (requires user confirmation)" if spec.requires_confirmation else ""
        lines.append(f"- {spec.name}: {spec.description}{confirm_note}")
    return "\n".join(lines)


def validate_skill_request(
    skill_name: str,
    arguments: dict[str, Any],
    confirmed: bool,
) -> tuple[bool, str | None, dict[str, Any]]:
    spec = SKILL_REGISTRY.get(skill_name)
    if not spec:
        return False, f"Skill '{skill_name}' is not in the restricted registry.", {}

    unknown_keys = set(arguments.keys()) - set(spec.allowed_args)
    if unknown_keys:
        return False, f"Unsupported argument(s) for {skill_name}: {', '.join(sorted(unknown_keys))}", {}

    for req_key in spec.required_args:
        val = arguments.get(req_key)
        if val is None or (isinstance(val, str) and not val.strip()):
            return False, f"Missing required argument '{req_key}' for {skill_name}.", {}

    if spec.requires_confirmation and not confirmed:
        return (
            False,
            f"Skill '{skill_name}' modifies student data and requires explicit user confirmation.",
            {"requires_confirmation": True, "skill": skill_name, "arguments": arguments},
        )

    return True, None, {"requires_confirmation": spec.requires_confirmation, "skill": skill_name, "arguments": arguments}
