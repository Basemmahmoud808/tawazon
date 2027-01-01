/**
 * Vercel Serverless Function: mints single-use ephemeral tokens for
 * Gemini Transcribe Live 1 (`models/gemini-transcribe-live-1`) so browsers
 * connect directly via WebSocket without exposing GEMINI_API_KEY.
 */
function setCorsHeaders(res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sanitizeVocabulary(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const word = raw.trim();
    if (!word || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
    if (out.length >= 500) break;
  }
  return out;
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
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

    const setupConfig: Record<string, any> = {
      model: "models/gemini-transcribe-live-1",
      generationConfig: { responseModalities: ["TEXT"] },
      inputAudioTranscription:
        vocabulary.length > 0 ? { customVocabulary: vocabulary } : {},
    };

    const tokenRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/auth_tokens?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uses: 1,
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
