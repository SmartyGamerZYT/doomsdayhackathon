"""Train a small binary blood-cell image screening model."""
from __future__ import annotations

import argparse
import json
import random
import re
import time
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps
from torch import nn
from torch.utils.data import DataLoader, Dataset

CLASSES = {"Uninfected": 0, "Parasitized": 1}
SIZE = 64


class SmearCNN(nn.Module):
    def __init__(self):
        super().__init__()
        self.features = nn.Sequential(
            nn.Conv2d(3, 32, 3, padding=1), nn.BatchNorm2d(32), nn.ReLU(inplace=True), nn.MaxPool2d(2),
            nn.Conv2d(32, 64, 3, padding=1), nn.BatchNorm2d(64), nn.ReLU(inplace=True), nn.MaxPool2d(2),
            nn.Conv2d(64, 128, 3, padding=1), nn.BatchNorm2d(128), nn.ReLU(inplace=True), nn.MaxPool2d(2),
            nn.Conv2d(128, 128, 3, padding=1), nn.BatchNorm2d(128), nn.ReLU(inplace=True),
            nn.AdaptiveAvgPool2d((1, 1)),
        )
        self.classifier = nn.Sequential(nn.Flatten(), nn.Dropout(0.3), nn.Linear(128, 1))

    def forward(self, x):
        return self.classifier(self.features(x)).squeeze(1)


def group_for(path: Path) -> str:
    # The source dataset names include slide/patient-style prefixes such as C100P61.
    match = re.match(r"^([A-Z]\d+(?:P\d+)?)", path.name)
    return match.group(1) if match else path.stem


def build_split(data_dir: Path, seed: int):
    by_group = defaultdict(list)
    for class_name, label in CLASSES.items():
        class_dir = data_dir / class_name
        if not class_dir.is_dir():
            raise FileNotFoundError(f"Expected class folder: {class_dir}")
        for path in class_dir.glob("*.png"):
            by_group[group_for(path)].append((path, label))
    if not by_group:
        raise ValueError(f"No PNG files found under {data_dir}")

    # Keep all crops from one source group in exactly one split.
    strata = defaultdict(list)
    for group, rows in by_group.items():
        has_positive = any(label == 1 for _, label in rows)
        has_negative = any(label == 0 for _, label in rows)
        strata[(has_positive, has_negative)].append(group)
    rng = random.Random(seed)
    split_groups = {"train": set(), "val": set(), "test": set()}
    for groups in strata.values():
        rng.shuffle(groups)
        n_train = max(1, round(len(groups) * 0.70))
        n_val = max(1, round(len(groups) * 0.15)) if len(groups) > 2 else 0
        for group in groups[:n_train]: split_groups["train"].add(group)
        for group in groups[n_train:n_train + n_val]: split_groups["val"].add(group)
        for group in groups[n_train + n_val:]: split_groups["test"].add(group)

    split_rows = {split: [row for group in groups for row in by_group[group]] for split, groups in split_groups.items()}
    if not split_rows["val"] or not split_rows["test"]:
        raise ValueError("Need at least three distinct source groups to create train/validation/test splits.")
    for split, rows in split_rows.items():
        labels = {label for _, label in rows}
        if len(labels) != 2:
            raise ValueError(f"Split '{split}' does not contain both classes. Review source-group labels before training.")
    return split_rows, split_groups


class CellImages(Dataset):
    def __init__(self, rows, augment=False):
        self.rows = rows
        self.augment = augment

    def __len__(self): return len(self.rows)

    def __getitem__(self, index):
        path, label = self.rows[index]
        with Image.open(path) as image:
            image = image.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)
            if self.augment:
                if random.random() < 0.5: image = ImageOps.mirror(image)
                if random.random() < 0.5: image = ImageOps.flip(image)
                if random.random() < 0.25: image = image.transpose(Image.Transpose.ROTATE_90)
            array = np.asarray(image, dtype=np.float32) / 127.5 - 1.0
        tensor = torch.from_numpy(array.transpose(2, 0, 1).copy())
        return tensor, torch.tensor(float(label), dtype=torch.float32)


def scores(model, loader, device):
    model.eval()
    probs, labels = [], []
    with torch.inference_mode():
        for images, targets in loader:
            logits = model(images.to(device))
            probs.extend(torch.sigmoid(logits).cpu().tolist())
            labels.extend(targets.tolist())
    return np.asarray(probs), np.asarray(labels, dtype=np.int32)


def auc_score(labels, probs):
    positives = int((labels == 1).sum()); negatives = int((labels == 0).sum())
    if not positives or not negatives: return float("nan")
    order = np.argsort(probs, kind="mergesort")
    ranks = np.empty(len(probs), dtype=np.float64); ranks[order] = np.arange(1, len(probs) + 1)
    return float((ranks[labels == 1].sum() - positives * (positives + 1) / 2) / (positives * negatives))


def metrics(labels, probs, threshold):
    predicted = probs >= threshold
    positive = labels == 1; negative = labels == 0
    tp = int((predicted & positive).sum()); fn = int((~predicted & positive).sum())
    tn = int((~predicted & negative).sum()); fp = int((predicted & negative).sum())
    return {"threshold": float(threshold), "accuracy": float((predicted == positive).mean()),
            "sensitivity": tp / max(1, tp + fn), "specificity": tn / max(1, tn + fp), "auc": auc_score(labels, probs),
            "true_positive": tp, "false_negative": fn, "true_negative": tn, "false_positive": fp}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True, type=Path, help="Dataset folder containing Parasitized/ and Uninfected/")
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "artifacts")
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)
    torch.set_num_threads(max(1, min(8, torch.get_num_threads())))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    rows, groups = build_split(args.data, args.seed)
    print("Device:", device)
    print("Images:", {name: len(value) for name, value in rows.items()})
    print("Source groups:", {name: len(value) for name, value in groups.items()})
    train_loader = DataLoader(CellImages(rows["train"], augment=True), batch_size=args.batch_size, shuffle=True, num_workers=0)
    val_loader = DataLoader(CellImages(rows["val"]), batch_size=args.batch_size, shuffle=False, num_workers=0)
    test_loader = DataLoader(CellImages(rows["test"]), batch_size=args.batch_size, shuffle=False, num_workers=0)
    model = SmearCNN().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.001, weight_decay=1e-4)
    loss_fn = nn.BCEWithLogitsLoss()
    args.output.mkdir(parents=True, exist_ok=True)
    model_path = args.output / "parasight_cnn.pth"
    best_val = float("inf")
    for epoch in range(1, args.epochs + 1):
        start = time.time(); model.train(); loss_sum = 0.0; seen = 0
        for images, labels in train_loader:
            images, labels = images.to(device), labels.to(device)
            optimizer.zero_grad(set_to_none=True)
            loss = loss_fn(model(images), labels)
            loss.backward(); optimizer.step()
            loss_sum += loss.item() * labels.size(0); seen += labels.size(0)
        val_probs, val_labels = scores(model, val_loader, device)
        val_loss = float(loss_fn(torch.tensor(np.log(np.clip(val_probs, 1e-6, 1-1e-6) / np.clip(1-val_probs, 1e-6, 1)), dtype=torch.float32), torch.tensor(val_labels, dtype=torch.float32)).item())
        print(f"Epoch {epoch}/{args.epochs} train_loss={loss_sum/max(1,seen):.4f} val_loss={val_loss:.4f} val_auc={auc_score(val_labels,val_probs):.4f} seconds={time.time()-start:.1f}", flush=True)
        if val_loss < best_val:
            best_val = val_loss
            torch.save({"state_dict": model.state_dict(), "input_size": SIZE, "class_names": ["Uninfected", "Parasitized"]}, model_path)

    checkpoint = torch.load(model_path, map_location=device, weights_only=True)
    model.load_state_dict(checkpoint["state_dict"])
    val_probs, val_labels = scores(model, val_loader, device)
    # Set the screening threshold on validation data to target at least 95% sensitivity where possible.
    positive_probs = np.sort(val_probs[val_labels == 1])
    cutoff_index = max(0, int(np.floor(0.05 * len(positive_probs))) - 1)
    threshold = float(max(0.01, positive_probs[cutoff_index] - 1e-6))
    test_probs, test_labels = scores(model, test_loader, device)
    report = {"validation": metrics(val_labels, val_probs, threshold), "test": metrics(test_labels, test_probs, threshold),
              "split_seed": args.seed, "split_method": "source-group split", "image_size": SIZE,
              "class_names": ["Uninfected", "Parasitized"], "dataset": {k: len(v) for k, v in rows.items()},
              "source_groups": {k: len(v) for k, v in groups.items()}, "warning": "Research prototype only; not clinically validated; human confirmation required."}
    checkpoint["threshold"] = threshold
    torch.save(checkpoint, model_path)
    (args.output / "metrics.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("Model:", model_path)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
