const env = require("#core/config/env");
const { HttpError } = require("#core/utils/http");

function requireCompreFace() {
  if (!env.comprefaceUrl || !env.comprefaceApiKey) {
    throw new HttpError(
      503,
      "Layanan CompreFace belum dikonfigurasi. Atur COMPREFACE_URL dan COMPREFACE_API_KEY.",
      "COMPREFACE_NOT_CONFIGURED",
    );
  }
}

async function sendImage(url, file, fields = {}, timeoutMs = 20000) {
  const form = new FormData();
  form.append(
    "file",
    new Blob([file.buffer], { type: file.mimetype }),
    file.originalname || "capture.jpg",
  );
  for (const [key, value] of Object.entries(fields))
    form.append(key, String(value));
  const response = await fetch(url, {
    method: "POST",
    headers: { "x-api-key": env.comprefaceApiKey },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new HttpError(
      502,
      body.message || "CompreFace tidak dapat memproses citra wajah.",
      "COMPREFACE_UPSTREAM_ERROR",
    );
  return body;
}

async function enrollFace(subject, file) {
  requireCompreFace();
  const url = `${env.comprefaceUrl.replace(/\/$/, "")}/api/v1/recognition/faces?subject=${encodeURIComponent(subject)}&det_prob_threshold=0.8`;
  return sendImage(url, file, {}, 60000);
}

async function deleteFace(imageId) {
  requireCompreFace();
  const response = await fetch(
    `${env.comprefaceUrl.replace(/\/$/, "")}/api/v1/recognition/faces/${encodeURIComponent(imageId)}`,
    {
      method: "DELETE",
      headers: { "x-api-key": env.comprefaceApiKey },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok && response.status !== 404)
    throw new HttpError(
      502,
      "Template wajah tidak dapat dihapus dari CompreFace.",
      "COMPREFACE_DELETE_FAILED",
    );
  return true;
}

async function verifyFace(imageId, file) {
  requireCompreFace();
  const url = `${env.comprefaceUrl.replace(/\/$/, "")}/api/v1/recognition/faces/${encodeURIComponent(imageId)}/verify?limit=1&det_prob_threshold=0.8`;
  const result = await sendImage(url, file);
  const first = Array.isArray(result.result) ? result.result[0] : null;
  const similarity = Number(
    first?.similarity ?? first?.subjects?.[0]?.similarity ?? 0,
  );
  return {
    verified:
      Number.isFinite(similarity) &&
      similarity >= env.comprefaceSimilarityThreshold,
    similarity,
    raw: result,
  };
}

async function verifyLiveness(file) {
  if (!env.livenessServiceUrl) {
    throw new HttpError(
      503,
      "Layanan liveness belum dikonfigurasi.",
      "LIVENESS_NOT_CONFIGURED",
    );
  }

  const form = new FormData();

  form.append(
    "file",
    new Blob([file.buffer], { type: file.mimetype }),
    file.originalname || "capture.jpg",
  );

  const headers = env.livenessApiKey ? { "x-api-key": env.livenessApiKey } : {};

  let response;

  try {
    response = await fetch(
      `${env.livenessServiceUrl.replace(/\/$/, "")}/api/v1/liveness/verify`,
      {
        method: "POST",
        headers,
        body: form,
        signal: AbortSignal.timeout(20000),
      },
    );
  } catch (error) {
    throw new HttpError(
      503,
      `Layanan liveness tidak dapat dihubungi: ${error.message}`,
      "LIVENESS_UNAVAILABLE",
    );
  }

  const body = await response.json().catch(() => ({}));

  // Ambil pesan error asli dari FastAPI
  const detail =
    typeof body.detail === "string"
      ? body.detail
      : Array.isArray(body.detail)
        ? body.detail.map((item) => item.msg).join("; ")
        : "Tidak ada detail error dari Liveness Service";

  // Validasi gambar atau payload
  if (response.status === 422) {
    throw new HttpError(422, detail, "LIVENESS_INVALID_IMAGE");
  }

  // Autentikasi internal
  if (response.status === 401) {
    throw new HttpError(
      503,
      "API Key Liveness tidak cocok. Periksa konfigurasi kedua service.",
      "LIVENESS_AUTH_FAILED",
    );
  }

  // Model belum siap
  if (response.status === 503) {
    throw new HttpError(503, detail, "LIVENESS_UNAVAILABLE");
  }

  // Format gambar tidak didukung
  if (response.status === 415) {
    throw new HttpError(415, detail, "LIVENESS_UNSUPPORTED_FORMAT");
  }

  // Gambar terlalu besar
  if (response.status === 413) {
    throw new HttpError(413, detail, "LIVENESS_FILE_TOO_LARGE");
  }

  if (!response.ok) {
    throw new HttpError(502, detail, "LIVENESS_UPSTREAM_ERROR");
  }

  if (typeof body.is_live !== "boolean") {
    throw new HttpError(
      502,
      "Respons Liveness Service tidak sesuai kontrak API.",
      "LIVENESS_INVALID_RESPONSE",
    );
  }

  return {
    isLive: body.is_live,
    score: Number(body.score || 0),
    model: body.model || "Silent-Face-Anti-Spoofing",
  };
}

module.exports = { enrollFace, verifyFace, verifyLiveness, deleteFace };
