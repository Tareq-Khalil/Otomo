"""Experimental PyTorch training & SFT loop (Colab T4 & local GPU friendly)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import torch

from otomo_lab.model import OtomoModelConfig, OtomoTransformer


@dataclass(frozen=True)
class TrainConfig:
    learning_rate: float = 3e-4
    batch_size: int = 8
    max_steps: int = 200
    grad_accum_steps: int = 4
    checkpoint_dir: str = "checkpoints"


def train_experimental_model(
    model_cfg: OtomoModelConfig,
    train_cfg: TrainConfig,
    token_blocks: list[list[int]],
) -> dict[str, float]:
    if not token_blocks:
        raise ValueError("token_blocks cannot be empty.")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = OtomoTransformer(model_cfg).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=train_cfg.learning_rate, weight_decay=0.1)

    data = torch.tensor(token_blocks, dtype=torch.long, device=device)
    model.train()
    last_loss = 0.0

    for step in range(1, train_cfg.max_steps + 1):
        optimizer.zero_grad(set_to_none=True)
        idx = torch.randint(0, data.size(0), (min(train_cfg.batch_size, data.size(0)),), device=device)
        batch = data[idx]
        x, y = batch[:, :-1], batch[:, 1:]
        _, loss = model(x, y)
        assert loss is not None
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        last_loss = float(loss.item())

    out_dir = Path(train_cfg.checkpoint_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.save({"model": model.state_dict(), "config": model_cfg.__dict__}, out_dir / "otomo_exp.pt")
    return {"final_loss": last_loss, "steps": float(train_cfg.max_steps)}
