/**
 * Optional Serverless Voice Proxy (for Vercel / Cloud deployment).
 * Set GROQ_API_KEY in your hosting environment variables and VITE_VOICE_API_URL=/api/transcribe
 * so all users on Brave, Firefox, Safari, and mobile get instant ~250ms voice recognition
 * without ever needing their own API key.
 */
export const config = {
  api: {
    bodyParser: false,
  },
};

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    return res.status(503).json({ error: "Voice proxy not configured" });
  }

  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const audioBuffer = Buffer.concat(chunks);
    const contentType = req.headers["content-type"] || "audio/webm";

    const form = new FormData();
    form.append("file", new Blob([audioBuffer], { type: contentType }), "recitation.webm");
    form.append("model", "whisper-large-v3-turbo");
    form.append("language", "ar");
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
    return res.status(200).json({ text: data?.text || "" });
  } catch {
    return res.status(500).json({ error: "Internal server error" });
  }
}
