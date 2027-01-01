import {
  applyCors,
  checkRateLimit,
  getClientIp,
  hashIp,
  isValidWavOrWebm,
  logSecurityEvent,
  verifyRequestAuth,
} from "./_security.js";

/**
 * Serverless Voice Proxy for Vercel.
 * Set GROQ_API_KEY in Vercel Project Settings -> Environment Variables
 * so all users on Brave, Firefox, Safari, Chrome, and mobile get instant ~250ms
 * Groq whisper-large-v3-turbo Arabic Quran transcription without any client API key.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
const ALLOWED_AUDIO_MIME_PREFIXES = [
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/webm",
];

const AUTH_RATE_LIMIT = { limit: 45, windowMs: 60 * 1000 }; // 45 / min
const GUEST_RATE_LIMIT = { limit: 10, windowMs: 60 * 1000 }; // 10 / min

function cleanTranscription(raw: string): string {
  return raw
    .replace(/\[.*?\]/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export default async function handler(req: any, res: any) {
  const cors = applyCors(req, res, "Content-Type, Authorization, X-Quran-Prompt");
  const ipHash = hashIp(getClientIp(req));
  const route = "/api/transcribe";

  if (req.method === "OPTIONS") {
    return res.status(cors.allowed ? 204 : 403).end();
  }

  if (req.method === "GET") {
    logSecurityEvent({ route, status: 200, ipHash, authenticated: false, reason: "health_check" });
    return res.status(200).json({
      ready: Boolean(process.env.GROQ_API_KEY),
      provider: "groq",
      model: "whisper-large-v3-turbo",
    });
  }

  if (req.method !== "POST") {
    logSecurityEvent({ route, status: 405, ipHash, authenticated: false, reason: "method_not_allowed" });
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!cors.allowed) {
    logSecurityEvent({ route, status: 403, ipHash, authenticated: false, reason: "origin_not_allowed" });
    return res.status(403).json({ error: "ORIGIN_NOT_ALLOWED" });
  }

  const auth = await verifyRequestAuth(req);
  if (auth.status === "invalid") {
    logSecurityEvent({ route, status: 401, ipHash, authenticated: false, reason: "invalid_auth_token" });
    return res.status(401).json({ error: "INVALID_AUTH_TOKEN" });
  }

  const isAuth = auth.status === "authenticated";
  const rateKey =
    auth.status === "authenticated" ? `tr:uid:${auth.uid}` : `tr:ip:${ipHash}`;
  const ratePolicy = isAuth ? AUTH_RATE_LIMIT : GUEST_RATE_LIMIT;
  const rl = checkRateLimit(rateKey, ratePolicy.limit, ratePolicy.windowMs);

  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    logSecurityEvent({ route, status: 429, ipHash, authenticated: isAuth, reason: "rate_limit_exceeded" });
    return res.status(429).json({ error: "RATE_LIMIT_EXCEEDED" });
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    logSecurityEvent({ route, status: 503, ipHash, authenticated: isAuth, reason: "groq_key_missing" });
    return res.status(503).json({ error: "GROQ_API_KEY_MISSING" });
  }

  const rawContentType = String(req.headers["content-type"] || "").toLowerCase().trim();
  if (!ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => rawContentType.startsWith(prefix))) {
    logSecurityEvent({ route, status: 415, ipHash, authenticated: isAuth, reason: "unsupported_media_type" });
    return res.status(415).json({ error: "UNSUPPORTED_MEDIA_TYPE" });
  }

  const rawContentLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(rawContentLength) && rawContentLength > MAX_AUDIO_BYTES) {
    logSecurityEvent({ route, status: 413, ipHash, authenticated: isAuth, bytes: rawContentLength, reason: "payload_too_large" });
    return res.status(413).json({ error: "PAYLOAD_TOO_LARGE" });
  }

  try {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_AUDIO_BYTES) {
        logSecurityEvent({ route, status: 413, ipHash, authenticated: isAuth, bytes: totalBytes, reason: "payload_too_large" });
        return res.status(413).json({ error: "PAYLOAD_TOO_LARGE" });
      }
      chunks.push(buf);
    }

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length < 1000) {
      logSecurityEvent({ route, status: 200, ipHash, authenticated: isAuth, bytes: audioBuffer.length, reason: "audio_too_short" });
      return res.status(200).json({ text: "" });
    }

    const sig = isValidWavOrWebm(audioBuffer);
    if (!sig.valid || !sig.ext) {
      logSecurityEvent({ route, status: 415, ipHash, authenticated: isAuth, bytes: audioBuffer.length, reason: "invalid_audio_signature" });
      return res.status(415).json({ error: "INVALID_AUDIO_SIGNATURE" });
    }

    const filename = sig.ext === "wav" ? "recitation.wav" : "recitation.webm";
    const safeMime = sig.ext === "wav" ? "audio/wav" : "audio/webm";

    let prompt = "تلاوة القرآن الكريم باللغة العربية الفصحى";
    const rawPromptHeader = req.headers["x-quran-prompt"];
    if (typeof rawPromptHeader === "string" && rawPromptHeader.trim()) {
      try {
        const decoded = decodeURIComponent(rawPromptHeader).trim();
        if (decoded) prompt = decoded.slice(0, 220);
      } catch {
        prompt = rawPromptHeader.trim().slice(0, 220);
      }
    }

    const form = new FormData();
    form.append("file", new Blob([audioBuffer], { type: safeMime }), filename);
    form.append("model", "whisper-large-v3-turbo");
    form.append("language", "ar");
    form.append("temperature", "0");
    form.append("prompt", prompt);
    form.append("response_format", "json");

    const groqRes = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
    });

    if (!groqRes.ok) {
      logSecurityEvent({ route, status: groqRes.status, ipHash, authenticated: isAuth, bytes: audioBuffer.length, reason: "groq_upstream_error" });
      return res.status(groqRes.status).json({ error: "Transcription failed" });
    }

    const data = await groqRes.json();
    const text = cleanTranscription(String(data?.text || ""));
    logSecurityEvent({ route, status: 200, ipHash, authenticated: isAuth, bytes: audioBuffer.length });
    return res.status(200).json({ text });
  } catch {
    logSecurityEvent({ route, status: 500, ipHash, authenticated: isAuth, reason: "internal_error" });
    return res.status(500).json({ error: "Internal server error" });
  }
}
