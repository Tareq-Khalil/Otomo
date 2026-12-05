"""Unit tests for Otomo Neural Lab tokenizer, dataset, and Transformer."""

from __future__ import annotations

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from otomo_lab.dataset import format_chatml
from otomo_lab.tokenizer import ByteBPETokenizer

try:
    import torch
    from otomo_lab.model import OtomoModelConfig, OtomoTransformer

    HAS_TORCH = True
except ImportError:
    HAS_TORCH = False


class TestTokenizerAndDataset(unittest.TestCase):
    def test_byte_bpe_roundtrip(self) -> None:
        tok = ByteBPETokenizer()
        tok.train(["Otomo-chan study schedule calculus", "Otomo-chan study tasks"], target_vocab_size=280)
        sample = "Otomo-chan study schedule"
        ids = tok.encode(sample, add_bos=True, add_eos=True)
        self.assertEqual(tok.decode(ids), sample)

    def test_chatml_formatting(self) -> None:
        text = format_chatml([{"role": "user", "content": "Hi"}, {"role": "assistant", "content": "Hello"}])
        self.assertIn("<|im_start|>user", text)
        self.assertIn("<|im_end|>", text)


@unittest.skipUnless(HAS_TORCH, "torch not installed in current Python environment")
class TestTransformerModel(unittest.TestCase):
    def test_forward_pass_and_loss(self) -> None:
        cfg = OtomoModelConfig(vocab_size=300, dim=64, n_layers=2, n_heads=4, n_kv_heads=2, hidden_dim=128, max_seq_len=32)
        model = OtomoTransformer(cfg)
        x = torch.randint(1, 300, (2, 16))
        y = torch.randint(1, 300, (2, 16))
        logits, loss = model(x, y)
        self.assertEqual(logits.shape, (2, 16, 300))
        self.assertIsNotNone(loss)


if __name__ == "__main__":
    unittest.main()
