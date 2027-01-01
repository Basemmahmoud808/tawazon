import {
  applyCors,
  checkRateLimit,
  getClientIp,
  hashIp,
  verifyRequestAuth,
} from "./_security.js";

/**
 * Vercel Serverless Function: mints single-use short-lived ephemeral tokens for
 * Gemini Transcribe Live 1 (`models/gemini-transcribe-live-1`) so browsers
 * connect directly via WebSocket without exposing GEMINI_API_KEY.
 */
const MAX_VOCAB_WORDS = 500;
const MAX_VOCAB_WORD_LEN = 40;
const MAX_VOCAB_TOTAL_CHARS = 16000;

const AUTH_RATE_LIMIT = { limit: 20, windowMs: 10 * 60 * 1000 }; // 20 / 10 min
const GUEST_RATE_LIMIT = { limit: 3, windowMs: 10 * 60 * 1000 }; // 3 / 10 min

function sanitizeVocabulary(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  let totalChars = 0;

  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const word = raw.trim().slice(0, MAX_VOCAB_WORD_LEN);
    if (!word || seen.has(word)) continue;
    if (totalChars + word.length > MAX_VOCAB_TOTAL_CHARS) break;
    seen.add(word);
    out.push(word);
    totalChars += word.length;
    if (out.length >= MAX_VOCAB_WORDS) break;
  }
  return out;
}

export default async function handler(req: any, res: any) {
  const cors = applyCors(req, res, "Content-Type, Authorization");

  if (req.method === "OPTIONS") {
    return res.status(cors.allowed ? 204 : 403).end();
  }

  if (req.method === "GET") {
    return res.status(200).json({
      ready: Boolean(process.env.GEMINI_API_KEY),
      provider: "gemini-live",
      model: "gemini-transcribe-live-1",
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
    auth.status === "authenticated" ? `lt:uid:${auth.uid}` : `lt:ip:${ipHash}`;
  const ratePolicy =
    auth.status === "authenticated" ? AUTH_RATE_LIMIT : GUEST_RATE_LIMIT;
  const rl = checkRateLimit(rateKey, ratePolicy.limit, ratePolicy.windowMs);

  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    return res.status(429).json({ error: "RATE_LIMIT_EXCEEDED" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: "GEMINI_API_KEY_MISSING" });
  }

  try {
    let bodyObj: any = req.body;
    if (typeof bodyObj === "string") {
      try {
        bodyObj = JSON.parse(bodyObj);
      } catch {
        bodyObj = {};
      }
    } else if (!bodyObj || typeof bodyObj !== "object") {
      bodyObj = {};
    }

    const vocabulary = sanitizeVocabulary(bodyObj.vocabulary);
    const nowMs = Date.now();
    const expireTime = new Date(nowMs + 15 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(nowMs + 2 * 60 * 1000).toISOString();

    const setupConfig: Record<string, any> = {
      model: "models/gemini-transcribe-live-1",
      generationConfig: { responseModalities: ["TEXT"] },
      inputAudioTranscription:
        vocabulary.length > 0 ? { customVocabulary: vocabulary } : {},
    };

    const tokenRes = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/auth_tokens",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          uses: 1,
          expireTime,
          newSessionExpireTime,
          bidiGenerateContentSetup: setupConfig,
        }),
      }
    );

    if (!tokenRes.ok) {
      return res.status(tokenRes.status).json({ error: "TOKEN_MINT_FAILED" });
    }

    const tokenData = await tokenRes.json();
    const tokenName = typeof tokenData?.name === "string" ? tokenData.name : "";
    if (!tokenName) {
      return res.status(502).json({ error: "TOKEN_MISSING_NAME" });
    }

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenName)}`;

    return res.status(200).json({
      token: tokenName,
      wsUrl,
      setup: setupConfig,
    });
  } catch {
    return res.status(500).json({ error: "Internal server error" });
  }
}
