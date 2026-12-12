import io
import os
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, File, Header, HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError
from torch import nn

SIZE = 64
MODEL_PATH = Path(os.getenv("MODEL_PATH", Path(__file__).parent / "artifacts" / "parasight_cnn.pth"))
MAX_IMAGE_BYTES = 3 * 1024 * 1024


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


app = FastAPI(title="ParaSight AI screening service", version="0.1.0")
model = None
threshold = 0.5


@app.on_event("startup")
def load_model():
    global model, threshold
    if not MODEL_PATH.is_file():
        raise RuntimeError(f"Model weights not found at {MODEL_PATH}")
    checkpoint = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
    model = SmearCNN()
    model.load_state_dict(checkpoint["state_dict"])
    model.eval()
    threshold = float(checkpoint.get("threshold", 0.5))


@app.get("/health")
def health():
    return {"ok": model is not None, "model_loaded": model is not None}


@app.post("/predict")
async def predict(file: UploadFile = File(...), x_api_key: str | None = Header(default=None)):
    expected_key = os.getenv("MODEL_API_KEY")
    if not expected_key:
        raise HTTPException(status_code=503, detail="Model API authentication is not configured.")
    if x_api_key != expected_key:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if file.content_type not in {"image/png", "image/jpeg", "image/webp"}:
        raise HTTPException(status_code=415, detail="Upload a PNG, JPEG, or WebP image.")
    content = await file.read(MAX_IMAGE_BYTES + 1)
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image must be 3 MB or smaller.")
    try:
        with Image.open(io.BytesIO(content)) as image:
            image = image.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)
            array = np.asarray(image, dtype=np.float32) / 127.5 - 1.0
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable image.")
    tensor = torch.from_numpy(array.transpose(2, 0, 1).copy()).unsqueeze(0)
    with torch.inference_mode():
        probability = float(torch.sigmoid(model(tensor)).item())
    is_flagged = probability >= threshold
    return {
        "result": "possible_parasites_detected" if is_flagged else "no_parasites_flagged_in_sample",
        "probability_parasitized": round(probability, 4),
        "confidence": round(probability if is_flagged else 1 - probability, 4),
        "threshold": round(threshold, 4),
        "human_review_required": True,
        "disclaimer": "Research prototype for screening support only. This is not a diagnosis; confirm with a qualified laboratory professional and an approved malaria test.",
    }
