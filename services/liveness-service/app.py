import os, sys, math, threading, logging
from pathlib import Path
import cv2
import numpy as np
from fastapi import FastAPI, File, UploadFile, Header, HTTPException

UPSTREAM = Path(os.getenv("SILENT_FACE_REPO", "/opt/Silent-Face-Anti-Spoofing"))
MODEL_DIR = UPSTREAM / "resources" / "anti_spoof_models"
TOKEN = os.getenv("LIVENESS_API_KEY", "")
THRESHOLD = float(os.getenv("LIVENESS_REAL_SCORE_THRESHOLD", "0.75"))
MAX_BYTES = 4 * 1024 * 1024

sys.path.insert(0, str(UPSTREAM))
from src.anti_spoof_predict import AntiSpoofPredict
from src.generate_patches import CropImage
from src.utility import parse_model_name

app = FastAPI(title="SIAKAD Silent-Face-Anti-Spoofing", version="1.0.0")
PREDICTOR = None
CROPPER = None
MODEL_READY = False
MODEL_ERROR = None
INFERENCE_LOCK = threading.Lock()
logger = logging.getLogger("liveness")


def model_files():
    if not MODEL_DIR.exists():
        return []
    return sorted([p for p in MODEL_DIR.iterdir() if p.is_file() and p.suffix == ".pth"])


@app.on_event("startup")
def initialize_models():
    global PREDICTOR, CROPPER, MODEL_READY, MODEL_ERROR
    try:
        models = model_files()
        detector_files = [
            UPSTREAM / "resources" / "detection_model" / "Widerface-RetinaFace.caffemodel",
            UPSTREAM / "resources" / "detection_model" / "deploy.prototxt",
        ]
        if not models or not all(p.exists() for p in detector_files):
            raise RuntimeError("Model MiniFASNet atau aset RetinaFace tidak ditemukan")
        os.chdir(UPSTREAM)
        predictor = AntiSpoofPredict(0)
        cropper = CropImage()
        # Validate that every shipped checkpoint can actually be deserialized
        # and loaded into the corresponding MiniFASNet architecture.
        for model_path in models:
            predictor._load_model(str(model_path))
        PREDICTOR, CROPPER = predictor, cropper
        MODEL_READY, MODEL_ERROR = True, None
        logger.info("Liveness models initialized: %s checkpoint(s)", len(models))
    except Exception as exc:
        PREDICTOR, CROPPER = None, None
        MODEL_READY, MODEL_ERROR = False, str(exc)
        logger.exception("Liveness model initialization failed")


def run_inference(image_bytes: bytes):
    if not MODEL_READY or PREDICTOR is None or CROPPER is None:
        raise HTTPException(status_code=503, detail="Model liveness belum berhasil diinisialisasi")
    image = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if image is None or image.ndim != 3:
        raise HTTPException(status_code=422, detail="Image tidak dapat dibaca")
    if min(image.shape[:2]) < 160:
        raise HTTPException(status_code=422, detail="Resolusi wajah terlalu rendah; gunakan kamera dengan pencahayaan cukup")
    models = model_files()
    # The predictor and cropper are initialized and checkpoint-validated at startup.
    predictor = PREDICTOR
    cropper = CROPPER
    height, width = image.shape[:2]
    detector_image = image
    if width * height >= 192 * 192:
        ratio = width / height
        detector_image = cv2.resize(image, (int(192 * math.sqrt(ratio)), int(192 / math.sqrt(ratio))), interpolation=cv2.INTER_LINEAR)
    blob = cv2.dnn.blobFromImage(detector_image, 1, mean=(104, 117, 123))
    with INFERENCE_LOCK:
        predictor.detector.setInput(blob, 'data')
        detections = predictor.detector.forward('detection_out').reshape(-1, 7)
    faces = detections[detections[:, 2] >= 0.6]
    if len(faces) == 0:
        raise HTTPException(status_code=422, detail="Wajah tidak terdeteksi dengan jelas")
    if len(faces) > 1:
        raise HTTPException(status_code=422, detail="Pastikan hanya satu wajah terlihat di dalam kamera")
    left, top, right, bottom = faces[0, 3] * width, faces[0, 4] * height, faces[0, 5] * width, faces[0, 6] * height
    bbox = [int(left), int(top), int(right - left + 1), int(bottom - top + 1)]
    if bbox[2] < 40 or bbox[3] < 40:
        raise HTTPException(status_code=422, detail="Wajah terlalu kecil; dekatkan kamera")
    prediction = np.zeros((1, 3), dtype=np.float32)
    with INFERENCE_LOCK:
        for model_path in models:
            h, w, model_type, scale = parse_model_name(model_path.name)
            params = {"org_img": image, "bbox": bbox, "scale": scale, "out_w": w, "out_h": h, "crop": True}
            if scale is None:
                params["crop"] = False
            patch = cropper.crop(**params)
            prediction += predictor.predict(patch, str(model_path))
    label = int(np.argmax(prediction))
    real_score = float(prediction[0][1] / max(len(models), 1))
    # Label 1 is RealFace in the official upstream test pipeline.
    return {"is_live": label == 1 and real_score >= THRESHOLD, "score": round(real_score, 5), "model": "Silent-Face-Anti-Spoofing / MiniFASNet", "model_count": len(models)}


@app.get("/health")
def health():
    return {
        "status": "ok" if MODEL_READY else "degraded",
        "model_loaded": MODEL_READY,
        "model_count": len(model_files()) if MODEL_READY else 0,
        "model": "Silent-Face-Anti-Spoofing",
        "error": MODEL_ERROR if not MODEL_READY else None,
    }


@app.post("/api/v1/liveness/verify")
async def verify(file: UploadFile = File(...), x_api_key: str = Header(default="")):
    if TOKEN and x_api_key != TOKEN:
        raise HTTPException(status_code=401, detail="invalid internal token")
    if not MODEL_READY:
        raise HTTPException(status_code=503, detail="Layanan liveness belum siap; model belum berhasil dimuat")
    if file.content_type not in ("image/jpeg", "image/png", "image/webp"):
        raise HTTPException(status_code=415, detail="Format gambar tidak didukung")
    image_bytes = await file.read(MAX_BYTES + 1)
    if len(image_bytes) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Ukuran gambar melebihi batas 4 MB")
    return run_inference(image_bytes)
