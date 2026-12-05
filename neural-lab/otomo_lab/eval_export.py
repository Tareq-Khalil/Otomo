"""Evaluation & export helpers for Otomo Neural Lab."""

from __future__ import annotations

import math
from pathlib import Path
import torch

from otomo_lab.model import OtomoModelConfig, OtomoTransformer


@torch.no_grad()
def evaluate_perplexity(model: OtomoTransformer, token_blocks: list[list[int]]) -> dict[str, float]:
    if not token_blocks:
        raise ValueError("Validation token_blocks cannot be empty.")
    model.eval()
    device = next(model.parameters()).device
    batch = torch.tensor(token_blocks, dtype=torch.long, device=device)
    x, y = batch[:, :-1], batch[:, 1:]
    _, loss = model(x, y)
    assert loss is not None
    nll = float(loss.item())
    return {"val_loss": nll, "perplexity": math.exp(min(20.0, nll))}


def export_safetensors(checkpoint_path: str | Path, output_path: str | Path) -> Path:
    from safetensors.torch import save_file

    ckpt = torch.load(checkpoint_path, map_location="cpu", weights_only=True)
    state_dict = ckpt["model"] if isinstance(ckpt, dict) and "model" in ckpt else ckpt
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    save_file(state_dict, str(out))
    return out
