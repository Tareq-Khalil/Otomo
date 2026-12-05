# Otomo Neural Lab (Experimental)

Independent PyTorch R&D module for building, fine-tuning, evaluating, and exporting future custom **Otomo-chan** language models.

> **Status:** Experimental training & architecture pipeline. Production inference in Otomo currently uses replaceable open-source weights via the Otomo AI Backend (`backend/`).

## Responsibilities
1. **Tokenizer (`otomo_lab/tokenizer.py`)** — Byte-level BPE experiments & ChatML special tokens (`<|im_start|>`, `<|im_end|>`).
2. **Dataset (`otomo_lab/dataset.py`)** — JSONL conversation/instruction dataset validation and packing.
3. **Transformer (`otomo_lab/model.py`)** — PyTorch decoder-only Transformer with RMSNorm, Rotary Positional Embeddings (RoPE), SwiGLU MLP, and Grouped-Query Attention (GQA).
4. **Training (`otomo_lab/train.py`)** — Mixed-precision training loop with cosine LR schedule, gradient accumulation, and checkpointing (sized for Google Colab free T4 15 GB VRAM).
5. **Evaluation (`otomo_lab/eval.py`)** — Validation loss & perplexity evaluation harness.
6. **Export & Quantization (`otomo_lab/export.py`)** — Checkpoint export (`safetensors` / PyTorch `.pt`) + `llama.cpp` GGUF conversion guide.

## Quick Start (Google Colab Free T4 or Local PyTorch)
```bash
cd neural-lab
pip install -e .
python -m unittest tests/test_lab.py -v
```
