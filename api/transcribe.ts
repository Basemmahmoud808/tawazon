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

function setCorsHeaders(res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Quran-Prompt");
}

function cleanTranscription(raw: string): string {
  return raw
    .replace(/\[.*?\]/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export default async function handler(req: any, res: any) {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    return res.status(204).end();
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

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return res.status(503).json({ error: "GROQ_API_KEY_MISSING" });
  }

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const audioBuffer = Buffer.concat(chunks);
    if (audioBuffer.length < 1000) {
      return res.status(200).json({ text: "" });
    }

    const contentType = String(req.headers["content-type"] || "audio/webm");
    const filename = contentType.includes("wav") ? "recitation.wav" : "recitation.webm";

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
    form.append("file", new Blob([audioBuffer], { type: contentType }), filename);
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
