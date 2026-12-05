"""Dataset preparation and JSONL ChatML loader for Otomo Neural Lab."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from otomo_lab.tokenizer import ByteBPETokenizer


def format_chatml(messages: list[dict[str, str]]) -> str:
    parts: list[str] = []
    for msg in messages:
        role = msg.get("role", "user").strip()
        content = msg.get("content", "").strip()
        parts.append(f"<|im_start|>{role}\n{content}<|im_end|>")
    return "\n".join(parts)


def load_jsonl_conversations(path: str | Path) -> list[str]:
    rows: list[str] = []
    with Path(path).open("r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            obj: dict[str, Any] = json.loads(line)
            if isinstance(obj.get("messages"), list):
                rows.append(format_chatml(obj["messages"]))
            elif isinstance(obj.get("text"), str):
                rows.append(obj["text"])
    return rows


def build_token_blocks(texts: list[str], tokenizer: ByteBPETokenizer, block_size: int) -> list[list[int]]:
    stream: list[int] = []
    for text in texts:
        stream.extend(tokenizer.encode(text, add_bos=True, add_eos=True))
    blocks: list[list[int]] = []
    for i in range(0, max(0, len(stream) - block_size), block_size):
        blocks.append(stream[i : i + block_size + 1])
    return blocks
