// Lightweight Web Worker: dynamically loads Transformers.js from CDN only when
// the user's browser (e.g. Brave/Firefox) blocks native Web Speech API.
let transcriberPromise: Promise<any> | null = null;

async function getTranscriber(onProgress: (pct: number) => void) {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      const cdnUrl = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0";
      const mod: any = await import(/* @vite-ignore */ cdnUrl);
      mod.env.allowLocalModels = false;
      const isMobile = /Android|iPhone|iPad|iPod/i.test(self.navigator?.userAgent || "");
      const modelName = isMobile ? "onnx-community/whisper-tiny" : "onnx-community/whisper-base";
      return mod.pipeline("automatic-speech-recognition", modelName, {
        dtype: "q8",
        progress_callback: (info: any) => {
          if (info?.status === "progress" && typeof info.progress === "number") {
            if (!info.file || info.file.includes(".onnx")) {
              onProgress(Math.round(info.progress));
            }
          }
        },
      });
    })();
  }
  return transcriberPromise;
}

self.addEventListener("message", async (event: MessageEvent) => {
  const { type, audio, requestId } = event.data || {};

  if (type === "preload") {
    try {
      await getTranscriber((progress) => {
        self.postMessage({ type: "progress", progress });
      });
      self.postMessage({ type: "ready" });
    } catch (err: any) {
      transcriberPromise = null;
      self.postMessage({
        type: "error",
        message: err?.message || "تعذر تجهيز محرك الصوت المحلي.",
      });
    }
    return;
  }

  if (type === "transcribe" && audio instanceof Float32Array) {
    try {
      const transcriber = await getTranscriber((progress) => {
        self.postMessage({ type: "progress", progress });
      });
      const output = await transcriber(audio, {
        language: "arabic",
        task: "transcribe",
      });
      const text = Array.isArray(output)
        ? output.map((o: any) => o?.text || "").join(" ").trim()
        : (output?.text || "").trim();
      self.postMessage({ type: "result", text, requestId });
    } catch (err: any) {
      self.postMessage({
        type: "error",
        message: err?.message || "تعذر تحليل الصوت.",
        requestId,
      });
    }
  }
});
