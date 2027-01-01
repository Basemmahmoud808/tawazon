import {
  applyCors,
  checkRateLimit,
  getClientIp,
  hashIp,
  logSecurityEvent,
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
  const ipHash = hashIp(getClientIp(req));
  const route = "/api/live-token";

  if (req.method === "OPTIONS") {
    return res.status(cors.allowed ? 204 : 403).end();
  }

  if (req.method === "GET") {
    logSecurityEvent({ route, status: 200, ipHash, authenticated: false, reason: "health_check" });
    return res.status(200).json({
      ready: Boolean(process.env.GEMINI_API_KEY),
      provider: "gemini-live",
      model: "gemini-transcribe-live-1",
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
    auth.status === "authenticated" ? `lt:uid:${auth.uid}` : `lt:ip:${ipHash}`;
  const ratePolicy = isAuth ? AUTH_RATE_LIMIT : GUEST_RATE_LIMIT;
  const rl = checkRateLimit(rateKey, ratePolicy.limit, ratePolicy.windowMs);

  res.setHeader("X-RateLimit-Remaining", String(rl.remaining));
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    logSecurityEvent({ route, status: 429, ipHash, authenticated: isAuth, reason: "rate_limit_exceeded" });
    return res.status(429).json({ error: "RATE_LIMIT_EXCEEDED" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    logSecurityEvent({ route, status: 503, ipHash, authenticated: isAuth, reason: "gemini_key_missing" });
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
      logSecurityEvent({ route, status: tokenRes.status, ipHash, authenticated: isAuth, reason: "token_mint_failed" });
      return res.status(tokenRes.status).json({ error: "TOKEN_MINT_FAILED" });
    }

    const tokenData = await tokenRes.json();
    const tokenName = typeof tokenData?.name === "string" ? tokenData.name : "";
    if (!tokenName) {
      logSecurityEvent({ route, status: 502, ipHash, authenticated: isAuth, reason: "token_missing_name" });
      return res.status(502).json({ error: "TOKEN_MISSING_NAME" });
    }

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(tokenName)}`;

    logSecurityEvent({ route, status: 200, ipHash, authenticated: isAuth });
    return res.status(200).json({
      token: tokenName,
      wsUrl,
      setup: setupConfig,
    });
  } catch {
    logSecurityEvent({ route, status: 500, ipHash, authenticated: isAuth, reason: "internal_error" });
    return res.status(500).json({ error: "Internal server error" });
  }
}
