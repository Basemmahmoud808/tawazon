// ES Module Web Worker: dynamically loads Transformers.js from CDN
// when the browser (e.g. Brave/Firefox) blocks native Web Speech API.
let transcriberPromise: Promise<any> | null = null;

function cleanArabicOutput(raw: string): string {
  return raw
    .replace(/\[.*?\]/g, " ")
    .replace(/\(.*?\)/g, " ")
    .replace(/[A-Za-z0-9_]+/g, (match) => {
      // Strip stray Latin noise when Arabic characters are present
      return /[\u0600-\u06FF]/.test(raw) ? " " : match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

async function getTranscriber(
  onProgress: (pct: number) => void,
  onStatus: (stage: string) => void
) {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      const cdnUrl =
        "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/dist/transformers.min.js";
      const mod: any = await import(/* @vite-ignore */ cdnUrl);
      mod.env.allowLocalModels = false;

      const fileProgress = new Map<string, { loaded: number; total: number }>();
      let initializingSent = false;

      const reportAggregate = () => {
        if (fileProgress.size === 0) return;
        let loadedSum = 0;
        let totalSum = 0;
        let allComplete = true;

        for (const entry of fileProgress.values()) {
          loadedSum += entry.loaded;
          totalSum += entry.total;
          if (entry.total <= 0 || entry.loaded < entry.total) {
            allComplete = false;
          }
        }

        if (totalSum > 0) {
          const pct = Math.min(99, Math.round((loadedSum / totalSum) * 100));
          onProgress(pct);
        }

        if (allComplete && !initializingSent) {
          initializingSent = true;
          onStatus("initializing");
        }
      };

      const modelName = "onnx-community/whisper-base";
      const pipe = await mod.pipeline("automatic-speech-recognition", modelName, {
        dtype: {
          encoder_model: "q8",
          decoder_model_merged: "q4",
        },
        progress_callback: (info: any) => {
          const fileKey: string = info?.file || info?.name || "";
          if (info?.status === "initiate" && fileKey && !fileProgress.has(fileKey)) {
            fileProgress.set(fileKey, { loaded: 0, total: 0 });
          } else if (info?.status === "progress" && fileKey) {
            const loaded = typeof info.loaded === "number" ? info.loaded : 0;
            const total = typeof info.total === "number" ? info.total : 0;
            if (total > 0) {
              fileProgress.set(fileKey, { loaded, total });
            } else if (typeof info.progress === "number") {
              fileProgress.set(fileKey, { loaded: info.progress, total: 100 });
            }
            reportAggregate();
          } else if (info?.status === "done" && fileKey) {
            const prev = fileProgress.get(fileKey);
            const total = prev && prev.total > 0 ? prev.total : 100;
            fileProgress.set(fileKey, { loaded: total, total });
            reportAggregate();
          }
        },
      });

      if (!initializingSent) {
        onStatus("initializing");
      }
      return pipe;
    })();
  }
  return transcriberPromise;
}

self.addEventListener("message", async (event: MessageEvent) => {
  const { type, audio, requestId } = event.data || {};

  if (type === "preload") {
    try {
      await getTranscriber(
        (progress) => self.postMessage({ type: "progress", progress }),
        (stage) => self.postMessage({ type: "status", stage })
      );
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
      const transcriber = await getTranscriber(
        (progress) => self.postMessage({ type: "progress", progress }),
        (stage) => self.postMessage({ type: "status", stage })
      );
      const output = await transcriber(audio, {
        language: "arabic",
        task: "transcribe",
        return_timestamps: false,
      });
      const rawText = Array.isArray(output)
        ? output.map((o: any) => o?.text || "").join(" ").trim()
        : (output?.text || "").trim();
      const text = cleanArabicOutput(rawText);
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
