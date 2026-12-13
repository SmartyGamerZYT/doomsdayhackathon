import io
import os
import asyncio
import base64
import hmac
import math
import json
import re
import time
from pathlib import Path

import httpx
import numpy as np
import torch
import torch.nn.functional as F
from fastapi import FastAPI, File, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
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
place_cache: dict[str, tuple[float, dict]] = {}
nominatim_lock = asyncio.Lock()
last_nominatim_request = 0.0
call_rooms: dict[str, set[WebSocket]] = {}


class PlaceSearch(BaseModel):
    query: str | None = Field(default=None, max_length=100)
    coordinates: dict[str, float] | None = None
    label: str | None = Field(default=None, max_length=180)


def valid_places_key(x_api_key: str | None) -> bool:
    expected_key = os.getenv("MODEL_API_KEY")
    return bool(expected_key and x_api_key and hmac.compare_digest(x_api_key, expected_key))


@app.post("/places/suggest")
async def suggest_places(payload: PlaceSearch, x_api_key: str | None = Header(default=None)):
    if not valid_places_key(x_api_key):
        raise HTTPException(status_code=401, detail="Unauthorized")
    query = (payload.query or "").strip()
    if len(query) < 3:
        return {"suggestions": []}
    cache_key = f"suggest:{query.casefold()}"
    cached = place_cache.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    global last_nominatim_request
    async with nominatim_lock:
        wait_for = 1.0 - (time.monotonic() - last_nominatim_request)
        if wait_for > 0:
            await asyncio.sleep(wait_for)
        last_nominatim_request = time.monotonic()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0), headers={"User-Agent": "ParaSightAI/0.2 (https://doomsdayhackathon.vercel.app)"}) as client:
                params = {"format": "jsonv2", "limit": 5, "q": query, "accept-language": "en"}
                if query.isdigit():
                    params["countrycodes"] = "in"
                response = await client.get("https://nominatim.openstreetmap.org/search", params=params)
                response.raise_for_status()
                results = response.json()
        except httpx.HTTPError:
            raise HTTPException(status_code=502, detail="Place suggestions are unavailable. Try again shortly.")
    result = {"suggestions": [{"label": item.get("display_name", query), "lat": float(item["lat"]), "lon": float(item["lon"])} for item in results]}
    place_cache[cache_key] = (time.monotonic() + 900, result)
    return result


def distance_km(a_lat: float, a_lon: float, b_lat: float, b_lon: float) -> float:
    radians = math.radians
    d_lat = radians(b_lat - a_lat)
    d_lon = radians(b_lon - a_lon)
    value = math.sin(d_lat / 2) ** 2 + math.cos(radians(a_lat)) * math.cos(radians(b_lat)) * math.sin(d_lon / 2) ** 2
    return 6371 * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


@app.post("/places/search")
async def search_places(payload: PlaceSearch, x_api_key: str | None = Header(default=None)):
    if not valid_places_key(x_api_key):
        raise HTTPException(status_code=401, detail="Unauthorized")

    query_text = (payload.query or "").strip()
    coordinates = payload.coordinates
    if not coordinates and not query_text:
        raise HTTPException(status_code=400, detail="Enter an area or allow location access.")

    cache_key = f"q:{query_text.casefold()}" if not coordinates else f"xy:{coordinates.get('lat', 0):.3f}:{coordinates.get('lon', 0):.3f}"
    cached = place_cache.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]

    global last_nominatim_request
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=8.0), headers={"User-Agent": "ParaSightAI/0.2 (https://doomsdayhackathon.vercel.app)", "Referer": "https://doomsdayhackathon.vercel.app/"}) as client:
        if coordinates:
            lat = float(coordinates.get("lat", 0))
            lon = float(coordinates.get("lon", 0))
            center_name = (payload.label or "Your approximate location")[:180]
        else:
            async with nominatim_lock:
                wait_for = 1.0 - (time.monotonic() - last_nominatim_request)
                if wait_for > 0:
                    await asyncio.sleep(wait_for)
                last_nominatim_request = time.monotonic()
                try:
                    params = {"format": "jsonv2", "limit": 1, "q": query_text, "accept-language": "en"}
                    if query_text.isdigit():
                        params["countrycodes"] = "in"
                    geocode = await client.get("https://nominatim.openstreetmap.org/search", params=params)
                    geocode.raise_for_status()
                    matches = geocode.json()
                except httpx.HTTPError:
                    raise HTTPException(status_code=502, detail="Area lookup is unavailable. Try again shortly.")
            if not matches:
                raise HTTPException(status_code=404, detail="No matching area found. Try a nearby town or district.")
            lat, lon = float(matches[0]["lat"]), float(matches[0]["lon"])
            center_name = ", ".join(matches[0].get("display_name", query_text).split(",")[:3])

    photon_params = [
        ("q", "clinic"), ("lat", str(lat)), ("lon", str(lon)),
        ("zoom", "15"), ("limit", "50"), ("lang", "en"),
        ("location_bias_scale", "0.2"),
        ("osm_tag", "amenity:clinic"), ("osm_tag", "amenity:hospital"),
        ("osm_tag", "amenity:doctors"), ("osm_tag", "healthcare:clinic"),
        ("osm_tag", "healthcare:hospital"), ("osm_tag", "healthcare:doctor"),
        ("osm_tag", "healthcare:laboratory"), ("osm_tag", "healthcare:diagnostic_centre"),
    ]
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0, connect=8.0), headers={"User-Agent": "ParaSightAI/0.2 (https://doomsdayhackathon.vercel.app)", "Accept-Language": "en"}) as client:
            response = await client.get("https://photon.komoot.io/api/", params=photon_params)
            response.raise_for_status()
            features = response.json().get("features", [])
    except (httpx.HTTPError, ValueError):
        raise HTTPException(status_code=502, detail="Nearby clinic search is unavailable. Please try again shortly.")

    supported = {"clinic", "hospital", "doctor", "doctors", "laboratory", "diagnostic_centre"}
    places = []
    seen = set()
    for feature in features:
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2 or not props.get("name"):
            continue
        category = str(props.get("osm_value") or props.get("type") or "medical facility").replace("_", " ")
        if category.replace(" ", "_").lower() not in supported:
            continue
        place_lon, place_lat = float(coords[0]), float(coords[1])
        distance = distance_km(lat, lon, place_lat, place_lon)
        if distance > 7:
            continue
        name = str(props["name"]).strip()
        if name.casefold() in supported or name.casefold() in {"healthcare", "medical centre", "medical center"}:
            continue
        identity = f"{props.get('osm_type', 'osm')}:{props.get('osm_id', name.casefold())}:{place_lat:.5f}:{place_lon:.5f}"
        if identity in seen:
            continue
        seen.add(identity)
        address = ", ".join(filter(None, [props.get("housenumber"), props.get("street"), props.get("district"), props.get("city"), props.get("state"), props.get("postcode"), props.get("country")]))
        places.append({"id": identity, "name": name, "type": category, "address": address or "Address not listed in OpenStreetMap", "lat": place_lat, "lon": place_lon, "phone": props.get("phone") or "", "hours": props.get("opening_hours") or "", "distance": round(distance, 2)})
    places.sort(key=lambda item: item["distance"])
    result = {"center": {"lat": lat, "lon": lon}, "centerName": center_name, "places": places}
    place_cache[cache_key] = (time.monotonic() + 3600, result)
    return result


@app.websocket("/signal/{room_id}")
async def call_signaling(websocket: WebSocket, room_id: str):
    origin = websocket.headers.get("origin", "")
    allowed_origin = re.fullmatch(r"https://doomsdayhackathon(?:-[a-z0-9-]+)?\.vercel\.app|http://localhost:\d+", origin)
    if not allowed_origin or not re.fullmatch(r"[a-f0-9-]{32,36}", room_id) or len(call_rooms.get(room_id, set())) >= 2:
        await websocket.close(code=1008)
        return

    await websocket.accept()
    peers = call_rooms.setdefault(room_id, set())
    peers.add(websocket)
    if len(peers) == 2:
        for peer in tuple(peers):
            await peer.send_json({"type": "peer-joined"})

    try:
        while True:
            raw_message = await websocket.receive_text()
            if len(raw_message) > 131072:
                await websocket.close(code=1009)
                break
            try:
                message = json.loads(raw_message)
            except json.JSONDecodeError:
                continue
            if message.get("type") not in {"offer", "answer", "ice-candidate", "hangup"}:
                continue
            for peer in tuple(peers):
                if peer is not websocket:
                    await peer.send_json(message)
    except WebSocketDisconnect:
        pass
    finally:
        peers.discard(websocket)
        for peer in tuple(peers):
            try:
                await peer.send_json({"type": "peer-left"})
            except Exception:
                peers.discard(peer)
        if not peers:
            call_rooms.pop(room_id, None)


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


def gradcam_overlay(tensor: torch.Tensor, model_input: Image.Image) -> str | None:
    """Return a Grad-CAM overlay for the parasitized-class score, if distinct."""
    captured: dict[str, torch.Tensor] = {}

    def capture_activation(_module, _inputs, output):
        captured["activation"] = output
        output.register_hook(lambda gradient: captured.__setitem__("gradient", gradient))

    handle = model.features[14].register_forward_hook(capture_activation)
    try:
        model.zero_grad(set_to_none=True)
        with torch.enable_grad():
            logit = model(tensor.detach().requires_grad_(True))
            logit.sum().backward()
        activation = captured.get("activation")
        gradient = captured.get("gradient")
        if activation is None or gradient is None:
            return None
        channel_weights = gradient.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((channel_weights * activation).sum(dim=1, keepdim=True))
        cam = F.interpolate(cam, size=(SIZE, SIZE), mode="bilinear", align_corners=False)[0, 0]
        low, high = cam.min(), cam.max()
        if not torch.isfinite(cam).all() or float(high - low) < 1e-8:
            return None
        heat = ((cam - low) / (high - low)).detach().cpu().numpy()
        # Warm colors show relative influence on the positive-class score.
        red = np.clip((heat - 0.20) / 0.80, 0, 1) * 255
        green = np.clip((heat - 0.45) / 0.55, 0, 1) * 170
        blue = np.zeros_like(heat)
        alpha = np.clip((heat - 0.20) / 0.80, 0, 1) * 150
        rgba = np.stack([red, green, blue, alpha], axis=-1).astype(np.uint8)
        base = model_input.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR).convert("RGBA")
        overlay = Image.fromarray(rgba, mode="RGBA")
        combined = Image.alpha_composite(base, overlay).resize((256, 256), Image.Resampling.NEAREST)
        output = io.BytesIO()
        combined.save(output, format="PNG")
        return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")
    finally:
        handle.remove()
        model.zero_grad(set_to_none=True)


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
            model_input = image.convert("RGB").resize((SIZE, SIZE), Image.Resampling.BILINEAR)
            image = model_input
            array = np.asarray(image, dtype=np.float32) / 127.5 - 1.0
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable image.")
    tensor = torch.from_numpy(array.transpose(2, 0, 1).copy()).unsqueeze(0)
    with torch.inference_mode():
        probability = float(torch.sigmoid(model(tensor)).item())
    explanation_image = gradcam_overlay(tensor, model_input)
    is_flagged = probability >= threshold
    return {
        "result": "possible_parasites_detected" if is_flagged else "no_parasites_flagged_in_sample",
        "probability_parasitized": round(probability, 4),
        "confidence": round(probability if is_flagged else 1 - probability, 4),
        "threshold": round(threshold, 4),
        "explanation_method": "Grad-CAM",
        "explanation_image": explanation_image,
        "explanation_note": "Warm areas show approximate image regions that influenced the parasitized-class score. They are not parasite outlines or a confirmed detection location.",
        "human_review_required": True,
        "disclaimer": "Research prototype for screening support only. This is not a diagnosis; confirm with a qualified laboratory professional and an approved malaria test.",
    }
