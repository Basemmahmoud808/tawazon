import { useState, useRef, useCallback, useEffect } from "react";

async function blobTo16kFloat32(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
  const ctx = new AudioCtx({ sampleRate: 16000 });
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    if (audioBuffer.sampleRate === 16000) {
      return audioBuffer.getChannelData(0).slice();
    }
    const offline = new OfflineAudioContext(
      1,
      Math.ceil(audioBuffer.duration * 16000),
      16000
    );
    const src = offline.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0).slice();
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function useUniversalArabicSpeech() {
  const isNativeSupported =
    typeof window !== "undefined" &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const voiceProxyUrl: string = (import.meta as any).env?.VITE_VOICE_API_URL || "";

  const [isListening, setIsListening] = useState(false);
  const [isModelLoading, setIsModelLoading] = useState(false);
  const [modelProgress, setModelProgress] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [engineMode, setEngineMode] = useState<"native" | "local">("native");
  const [error, setError] = useState("");

  const recognitionRef = useRef<any>(null);
  const workerRef = useRef<Worker | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const meterStreamRef = useRef<MediaStream | null>(null);
  const meterCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeTypeRef = useRef<string>("audio/webm");
  const isModelReadyRef = useRef(false);
  const isProcessingRef = useRef(false);
  const activeFallbackRef = useRef(false);
  const useFallbackModeRef = useRef(!isNativeSupported);
  const hasReceivedNativeResultRef = useRef(false);
  const nativeWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const processAccumulatedAudioRef = useRef<() => Promise<void>>(async () => {});

  const stopMeter = useCallback(() => {
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (meterCtxRef.current) {
      void meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    if (meterStreamRef.current) {
      meterStreamRef.current.getTracks().forEach((t) => t.stop());
      meterStreamRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startMeter = useCallback(
    async (existingStream?: MediaStream) => {
      stopMeter();
      try {
        const stream =
          existingStream ||
          (await navigator.mediaDevices.getUserMedia({ audio: true }));
        if (!existingStream) meterStreamRef.current = stream;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        meterCtxRef.current = ctx;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        const source = ctx.createMediaStreamSource(stream);
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (!meterCtxRef.current) return;
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = sum / data.length;
          setMicLevel(Math.min(100, Math.round((avg / 90) * 100)));
          meterRafRef.current = requestAnimationFrame(tick);
        };
        meterRafRef.current = requestAnimationFrame(tick);
      } catch {
        // Ignore meter failure if audio permission was not yet granted
      }
    },
    [stopMeter]
  );

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(
      new URL("../workers/whisperWorker.ts", import.meta.url),
      { type: "module" }
    );
    worker.onmessage = (event: MessageEvent) => {
      const { type, progress, text, message } = event.data || {};
      if (type === "progress") {
        setIsModelLoading(true);
        setModelProgress(progress || 0);
      } else if (type === "ready") {
        isModelReadyRef.current = true;
        setIsModelLoading(false);
        setModelProgress(100);
        if (chunksRef.current.length > 0 && activeFallbackRef.current) {
          void processAccumulatedAudioRef.current();
        }
      } else if (type === "result") {
        isModelReadyRef.current = true;
        isProcessingRef.current = false;
        setIsModelLoading(false);
        setIsTranscribing(false);
        if (typeof text === "string" && text.trim()) {
          setTranscript(text.trim());
        }
      } else if (type === "error") {
        isProcessingRef.current = false;
        setIsModelLoading(false);
        setIsTranscribing(false);
        if (message) setError(message);
      }
    };
    workerRef.current = worker;
    return worker;
  }, []);

  const stopMediaCapture = useCallback(() => {
    activeFallbackRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    mediaRecorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const stopNativeSpeech = useCallback(() => {
    if (nativeWatchdogRef.current) {
      clearTimeout(nativeWatchdogRef.current);
      nativeWatchdogRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    stopNativeSpeech();
    stopMediaCapture();
    stopMeter();
    setIsListening(false);
    setInterimTranscript("");
  }, [stopNativeSpeech, stopMediaCapture, stopMeter]);

  const processAccumulatedAudio = useCallback(async () => {
    if (chunksRef.current.length === 0 || isProcessingRef.current) return;
    const blob = new Blob(chunksRef.current, { type: mimeTypeRef.current });
    if (blob.size < 1200) return;

    if (voiceProxyUrl) {
      try {
        isProcessingRef.current = true;
        setIsTranscribing(true);
        const res = await fetch(voiceProxyUrl, {
          method: "POST",
          headers: { "Content-Type": mimeTypeRef.current },
          body: blob,
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.text) setTranscript(String(data.text).trim());
        }
      } catch {
        // Silent retry on next chunk
      } finally {
        isProcessingRef.current = false;
        setIsTranscribing(false);
      }
      return;
    }

    if (!isModelReadyRef.current) return;
    try {
      isProcessingRef.current = true;
      setIsTranscribing(true);
      const float32 = await blobTo16kFloat32(blob);
      const worker = ensureWorker();
      worker.postMessage({ type: "transcribe", audio: float32 }, [float32.buffer]);
    } catch {
      isProcessingRef.current = false;
      setIsTranscribing(false);
    }
  }, [voiceProxyUrl, ensureWorker]);

  useEffect(() => {
    processAccumulatedAudioRef.current = processAccumulatedAudio;
  }, [processAccumulatedAudio]);

  const startUniversalVoiceMic = useCallback(async () => {
    setError("");
    setEngineMode("local");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("هذا المتصفح لا يدعم الوصول للمايكروفون.");
      return;
    }

    if (!voiceProxyUrl && !isModelReadyRef.current) {
      const worker = ensureWorker();
      setIsModelLoading(true);
      worker.postMessage({ type: "preload" });
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      void startMeter(stream);

      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const supportedType = preferred.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      mimeTypeRef.current = supportedType || "audio/webm";

      const recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          if (activeFallbackRef.current) {
            void processAccumulatedAudio();
          }
        }
      };

      recorder.onstop = () => {
        if (chunksRef.current.length > 0) {
          void processAccumulatedAudio();
        }
      };

      mediaRecorderRef.current = recorder;
      activeFallbackRef.current = true;
      recorder.start(1400);
      setIsListening(true);
    } catch (err: any) {
      stopMediaCapture();
      stopMeter();
      setIsListening(false);
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        setError("يرجى السماح بصلاحية المايكروفون في المتصفح لبدء التسميع.");
      } else {
        setError("تعذر تشغيل المايكروفون. تأكد من توصيل مايكروفون.");
      }
    }
  }, [voiceProxyUrl, ensureWorker, processAccumulatedAudio, stopMediaCapture, startMeter, stopMeter]);

  const startNativeSpeech = useCallback(async () => {
    setError("");
    setEngineMode("native");
    hasReceivedNativeResultRef.current = false;

    // Brave blocks Google Web Speech servers silently or with network error; use local Whisper immediately
    const isBrave = Boolean((navigator as any).brave && (await (navigator as any).brave.isBrave?.()));
    if (isBrave) {
      useFallbackModeRef.current = true;
      void startUniversalVoiceMic();
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRec();
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;

    void startMeter();

    recognition.onresult = (event: any) => {
      hasReceivedNativeResultRef.current = true;
      if (nativeWatchdogRef.current) {
        clearTimeout(nativeWatchdogRef.current);
        nativeWatchdogRef.current = null;
      }
      let finalChunk = "";
      let interimChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || "";
        if (res.isFinal) {
          finalChunk += " " + text;
        } else {
          interimChunk += " " + text;
        }
      }
      if (finalChunk.trim()) {
        setTranscript((prev) => `${prev} ${finalChunk}`.trim());
      }
      setInterimTranscript(interimChunk.trim());
    };

    recognition.onerror = (event: any) => {
      const code = event?.error;
      if (code === "no-speech" || code === "aborted") return;

      stopNativeSpeech();
      stopMeter();
      setIsListening(false);

      if (code === "not-allowed" || code === "service-not-allowed") {
        setError("يرجى السماح بصلاحية المايكروفون من إعدادات المتصفح.");
      } else if (code === "audio-capture") {
        setError("لم يتم العثور على مايكروفون متصل بالجهاز.");
      } else {
        useFallbackModeRef.current = true;
        void startUniversalVoiceMic();
      }
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        try {
          recognition.start();
        } catch {
          setIsListening(false);
        }
      }
    };

    try {
      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);

      // Watchdog: if native speech yields 0 results after 5s, switch seamlessly to local engine
      nativeWatchdogRef.current = setTimeout(() => {
        if (!hasReceivedNativeResultRef.current && recognitionRef.current === recognition) {
          stopNativeSpeech();
          useFallbackModeRef.current = true;
          void startUniversalVoiceMic();
        }
      }, 5000);
    } catch {
      useFallbackModeRef.current = true;
      void startUniversalVoiceMic();
    }
  }, [stopNativeSpeech, startUniversalVoiceMic, startMeter, stopMeter]);

  const startListening = useCallback(() => {
    stopListening();
    if (useFallbackModeRef.current || !isNativeSupported) {
      void startUniversalVoiceMic();
    } else {
      void startNativeSpeech();
    }
  }, [isNativeSupported, startNativeSpeech, startUniversalVoiceMic, stopListening]);

  const resetTranscript = useCallback(() => {
    setTranscript("");
    setInterimTranscript("");
    setError("");
    chunksRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [stopListening]);

  return {
    isListening,
    isModelLoading,
    modelProgress,
    isTranscribing,
    transcript,
    interimTranscript,
    micLevel,
    engineMode,
    error,
    startListening,
    stopListening,
    resetTranscript,
  };
}
