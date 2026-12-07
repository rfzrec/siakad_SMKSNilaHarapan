# Silent-Face-Anti-Spoofing adapter

This service wraps the official MiniVision Silent-Face-Anti-Spoofing repository and its RetinaFace + MiniFASNet inference pipeline. The image is evaluated by the model files in the upstream `resources/anti_spoof_models` directory. At startup, the service instantiates RetinaFace/MiniFASNet and attempts to deserialize every `.pth` checkpoint; `/health` reports `model_loaded: true` only after those checks succeed. The service uses the upstream label convention (`1 = RealFace`) and averages the real-face score across the model files.

The Docker build clones the upstream repository. The upstream repository is Apache-2.0 licensed; retain its license and attribution when redistributing. Check the exact model files, dataset terms and model provenance before operational/commercial deployment.

## Configuration
- `LIVENESS_API_KEY`: internal shared token.
- `LIVENESS_REAL_SCORE_THRESHOLD`: initial test threshold (default 0.75); calibrate on representative school phone cameras and attack samples before production.

## Run
`docker compose --profile ai up -d --build liveness-service`

The adapter is CPU-based and starts one worker because PyTorch model initialization is memory-heavy. Model readiness is validated during application startup; an invalid/missing checkpoint leaves health degraded and verification fails closed. It is a still-image RGB anti-spoofing model, not a guarantee against all deepfake/replay attacks. Test print, screen replay, video replay, low light, glasses, camera models, face angles and real-user variability. Evaluate APCER/BPCER/ACER; do not accept the default threshold as production-certified.
