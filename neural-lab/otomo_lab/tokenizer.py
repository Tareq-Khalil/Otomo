"""Experimental byte-level BPE tokenizer for Otomo Neural Lab."""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path


SPECIAL_TOKENS = {
    "<|pad|>": 0,
    "<|bos|>": 1,
    "<|eos|>": 2,
    "<|im_start|>": 3,
    "<|im_end|>": 4,
}


class ByteBPETokenizer:
    """Minimal pure-Python byte-level BPE tokenizer for reproducible experiments."""

    def __init__(self, merges: list[tuple[tuple[int, int], int]] | None = None) -> None:
        self.merges: list[tuple[tuple[int, int], int]] = merges or []
        self.merge_ranks: dict[tuple[int, int], int] = {pair: new_id for pair, new_id in self.merges}
        self.base_offset = len(SPECIAL_TOKENS)
        self.vocab: dict[int, bytes] = {idx: tok.encode("utf-8") for tok, idx in SPECIAL_TOKENS.items()}
        for b in range(256):
            self.vocab[self.base_offset + b] = bytes([b])
        for (a, b), new_id in self.merges:
            self.vocab[new_id] = self.vocab[a] + self.vocab[b]

    @property
    def vocab_size(self) -> int:
        return self.base_offset + 256 + len(self.merges)

    def train(self, texts: list[str], target_vocab_size: int = 512) -> None:
        num_merges = max(0, target_vocab_size - (self.base_offset + 256))
        ids_corpus = [[self.base_offset + b for b in text.encode("utf-8")] for text in texts if text]
        merges: list[tuple[tuple[int, int], int]] = []
        next_id = self.base_offset + 256

        for _ in range(num_merges):
            counts: Counter[tuple[int, int]] = Counter()
            for seq in ids_corpus:
                for pair in zip(seq, seq[1:]):
                    counts[pair] += 1
            if not counts:
                break
            best_pair, freq = counts.most_common(1)[0]
            if freq < 2:
                break
            merges.append((best_pair, next_id))
            ids_corpus = [self._replace_pair(seq, best_pair, next_id) for seq in ids_corpus]
            next_id += 1

        self.__init__(merges)

    @staticmethod
    def _replace_pair(seq: list[int], pair: tuple[int, int], new_id: int) -> list[int]:
        out: list[int] = []
        i = 0
        while i < len(seq):
            if i < len(seq) - 1 and seq[i] == pair[0] and seq[i + 1] == pair[1]:
                out.append(new_id)
                i += 2
            else:
                out.append(seq[i])
                i += 1
        return out

    def encode(self, text: str, add_bos: bool = False, add_eos: bool = False) -> list[int]:
        tokens = [self.base_offset + b for b in text.encode("utf-8")]
        for pair, new_id in self.merges:
            tokens = self._replace_pair(tokens, pair, new_id)
        if add_bos:
            tokens = [SPECIAL_TOKENS["<|bos|>"]] + tokens
        if add_eos:
            tokens = tokens + [SPECIAL_TOKENS["<|eos|>"]]
        return tokens

    def decode(self, ids: list[int]) -> str:
        byte_chunks = [
            self.vocab[idx]
            for idx in ids
            if idx in self.vocab and idx >= self.base_offset
        ]
        return b"".join(byte_chunks).decode("utf-8", errors="replace")

    def save(self, path: str | Path) -> None:
        data = {"merges": [[list(pair), new_id] for pair, new_id in self.merges]}
        Path(path).write_text(json.dumps(data, indent=2), encoding="utf-8")

    @classmethod
    def load(cls, path: str | Path) -> "ByteBPETokenizer":
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        merges = [((int(a), int(b)), int(new_id)) for (a, b), new_id in data.get("merges", [])]
        return cls(merges=merges)
