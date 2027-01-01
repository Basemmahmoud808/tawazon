import {
  applyCors,
  checkRateLimit,
  getClientIp,
  hashIp,
  isValidWavOrWebm,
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

  if (req.method === "OPTIONS") {
    return res.status(cors.allowed ? 204 : 403).end();
  }

  if (req.method === "GET") {
    return res.status(200).json({
      ready: Boolean(process.env.GROQ_API_KEY),
      provider: "groq",
      model: "whisper-large-v3-turbo",
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!cors.allowed) {
    return res.status(403).json({ error: "ORIGIN_NOT_ALLOWED" });
  }

  const auth = await verifyRequestAuth(req);
  if (auth.status === "invalid") {
    return res.status(401).json({ error: "INVALID_AUTH_TOKEN" });
  }

  const ipHash = hashIp(getClientIp(req));
  const rateKey =
    auth.status === "authenticated" ? `tr:uid:${auth.uid}` : `tr:ip:${ipHash}`;
  const ratePolicy =
    auth.status === "authenticated" ? AUTH_RATE_LIMIT : GUEST_RATE_LIMIT;
  const rl = checkRateLimit(rateKey, ratePolicy.limit, ratePolicy.windowMs);

  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "RATE_LIMIT_EXCEEDED" });
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return res.status(503).json({ error: "GROQ_API_KEY_MISSING" });
  }

  const rawContentType = String(req.headers["content-type"] || "").toLowerCase().trim();
  if (!ALLOWED_AUDIO_MIME_PREFIXES.some((prefix) => rawContentType.startsWith(prefix))) {
    return res.status(415).json({ error: "UNSUPPORTED_MEDIA_TYPE" });
  }

  const rawContentLength = Number(req.headers["content-length"] || 0);
  if (Number.isFinite(rawContentLength) && rawContentLength > MAX_AUDIO_BYTES) {
    return res.status(413).json({ error: "PAYLOAD_TOO_LARGE" });
  }

  try {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_AUDIO_BYTES) {
        return res.status(413).json({ error: "PAYLOAD_TOO_LARGE" });
      }
      chunks.push(buf);
    }

    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length < 1000) {
      return res.status(200).json({ text: "" });
    }

    const sig = isValidWavOrWebm(audioBuffer);
    if (!sig.valid || !sig.ext) {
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
      return res.status(groqRes.status).json({ error: "Transcription failed" });
    }

    const data = await groqRes.json();
    const text = cleanTranscription(String(data?.text || ""));
    return res.status(200).json({ text });
  } catch {
    return res.status(500).json({ error: "Internal server error" });
  }
}
