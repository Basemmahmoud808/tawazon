import { useState, useRef, useCallback, useEffect } from "react";
import {
  getLocalWhisperState,
  subscribeLocalWhisper,
  preloadLocalWhisper,
  transcribeWithLocalWhisper,
  isBraveBrowserDetected,
  type LocalWhisperState,
} from "../utils/localWhisperSingleton";

export const DEFAULT_VOICE_PROXY_URL = "https://tawazon-iota.vercel.app/api/transcribe";

export async function checkGroqProxyReady(
  url: string = (import.meta as any).env?.VITE_VOICE_API_URL || DEFAULT_VOICE_PROXY_URL
): Promise<boolean> {
  if (!url) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(url, {
      method: "GET",
      signal: controller.signal,
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.ready);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const TARGET_SAMPLE_RATE = 16000;
const RMS_THRESHOLD = 0.012;
const PRE_ROLL_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.25); // 250ms
const MIN_SPEECH_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 0.4); // 400ms
const LOCAL_MAX_CHUNK_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 3.8); // 3.8s
const GROQ_MAX_CHUNK_SAMPLES = Math.round(TARGET_SAMPLE_RATE * 3.0); // 3.0s
const LOCAL_SILENCE_FLUSH_MS = 650;
const GROQ_SILENCE_FLUSH_MS = 500;
const TRANSCRIBE_TIMEOUT_MS = 25000;
const MAX_QUEUE_SIZE = 4;

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === TARGET_SAMPLE_RATE) {
    return input.slice();
  }
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    output[i] = count > 0 ? sum / count : input[start] || 0;
  }
  return output;
}

function concatFloat32(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function float32ToWavBlob(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function useUniversalArabicSpeech(quranPrompt = "") {
  const isNativeSupported =
    typeof window !== "undefined" &&
    Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  const voiceProxyUrl: string =
    (import.meta as any).env?.VITE_VOICE_API_URL || DEFAULT_VOICE_PROXY_URL;

  const [whisperState, setWhisperState] = useState<LocalWhisperState>(getLocalWhisperState);
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [engineMode, setEngineMode] = useState<"native" | "groq" | "local">("native");
  const [isBraveBrowser, setIsBraveBrowser] = useState(false);
  const [error, setError] = useState("");

  const recognitionRef = useRef<any>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorNodeRef = useRef<ScriptProcessorNode | null>(null);
  const pendingAudioRef = useRef<Float32Array[]>([]);
  const preRollRef = useRef<Float32Array>(new Float32Array(0));
  const speechChunksRef = useRef<Float32Array[]>([]);
  const speechSampleCountRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const lastVoiceTimeRef = useRef(0);
  const isProcessingRef = useRef(false);
  const activeFallbackRef = useRef(false);
  const useFallbackModeRef = useRef(!isNativeSupported);
  const engineModeRef = useRef<"native" | "groq" | "local">("native");
  const groqAvailableRef = useRef<boolean | null>(null);
  const groqFailCountRef = useRef(0);
  const quranPromptRef = useRef(quranPrompt);
  const processNextAudioRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    quranPromptRef.current = quranPrompt;
  }, [quranPrompt]);

  useEffect(() => {
    return subscribeLocalWhisper(setWhisperState);
  }, []);

  const stopPcmCapture = useCallback(() => {
    activeFallbackRef.current = false;
    if (processorNodeRef.current) {
      processorNodeRef.current.onaudioprocess = null;
      try {
        processorNodeRef.current.disconnect();
      } catch {}
      processorNodeRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {}
      sourceNodeRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    preRollRef.current = new Float32Array(0);
    speechChunksRef.current = [];
    speechSampleCountRef.current = 0;
    isSpeakingRef.current = false;
    isProcessingRef.current = false;
    setIsTranscribing(false);
    setMicLevel(0);
  }, []);

  const stopNativeSpeech = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    stopNativeSpeech();
    stopPcmCapture();
    setIsListening(false);
    setInterimTranscript("");
  }, [stopNativeSpeech, stopPcmCapture]);

  const switchToLocalFallback = useCallback((requeueSamples?: Float32Array) => {
    groqAvailableRef.current = false;
    groqFailCountRef.current = 0;
    engineModeRef.current = "local";
    setEngineMode("local");
    preloadLocalWhisper();
    if (requeueSamples && requeueSamples.length >= MIN_SPEECH_SAMPLES) {
      pendingAudioRef.current = [requeueSamples, ...pendingAudioRef.current].slice(
        -MAX_QUEUE_SIZE
      );
    }
  }, []);

  const processNextAudio = useCallback(async () => {
    if (pendingAudioRef.current.length === 0 || isProcessingRef.current) return;
    const samples = pendingAudioRef.current.shift()!;
    if (samples.length < MIN_SPEECH_SAMPLES) {
      if (pendingAudioRef.current.length > 0) void processNextAudio();
      return;
    }

    if (engineModeRef.current === "groq") {
      try {
        isProcessingRef.current = true;
        setIsTranscribing(true);
        const wavBlob = float32ToWavBlob(samples, TARGET_SAMPLE_RATE);
        const promptHeader = encodeURIComponent(
          quranPromptRef.current || "تلاوة القرآن الكريم"
        );
        const res = await fetch(voiceProxyUrl, {
          method: "POST",
          headers: {
            "Content-Type": "audio/wav",
            "X-Quran-Prompt": promptHeader,
          },
          body: wavBlob,
        });

        if (res.status === 503) {
          switchToLocalFallback(samples);
          return;
        }

        if (!res.ok) {
          groqFailCountRef.current += 1;
          if (groqFailCountRef.current >= 2) {
            switchToLocalFallback(samples);
          }
          return;
        }

        groqFailCountRef.current = 0;
        const data = await res.json();
        const text = typeof data?.text === "string" ? data.text.trim() : "";
        if (text && activeFallbackRef.current) {
          setTranscript((prev) => `${prev} ${text}`.trim());
        }
      } catch {
        groqFailCountRef.current += 1;
        if (groqFailCountRef.current >= 2) {
          switchToLocalFallback(samples);
        }
      } finally {
        isProcessingRef.current = false;
        setIsTranscribing(false);
        if (pendingAudioRef.current.length > 0 && activeFallbackRef.current) {
          void processNextAudioRef.current();
        }
      }
      return;
    }

    if (!getLocalWhisperState().isReady) {
      pendingAudioRef.current = [samples, ...pendingAudioRef.current].slice(-MAX_QUEUE_SIZE);
      return;
    }

    try {
      isProcessingRef.current = true;
      setIsTranscribing(true);
      const text = await transcribeWithLocalWhisper(samples, TRANSCRIBE_TIMEOUT_MS);
      if (text && activeFallbackRef.current) {
        setTranscript((prev) => `${prev} ${text}`.trim());
      }
    } catch (err: any) {
      setError(err?.message || "تعذر تحليل الصوت.");
    } finally {
      isProcessingRef.current = false;
      setIsTranscribing(false);
      if (pendingAudioRef.current.length > 0 && activeFallbackRef.current) {
        void processNextAudioRef.current();
      }
    }
  }, [voiceProxyUrl, switchToLocalFallback]);

  useEffect(() => {
    processNextAudioRef.current = processNextAudio;
  }, [processNextAudio]);

  useEffect(() => {
    if (
      whisperState.isReady &&
      engineModeRef.current === "local" &&
      activeFallbackRef.current &&
      pendingAudioRef.current.length > 0
    ) {
      void processNextAudioRef.current();
    }
  }, [whisperState.isReady]);

  const enqueuePhrase = useCallback((phrase: Float32Array) => {
    if (phrase.length < MIN_SPEECH_SAMPLES) return;
    pendingAudioRef.current.push(phrase);
    if (pendingAudioRef.current.length > MAX_QUEUE_SIZE) {
      pendingAudioRef.current = pendingAudioRef.current.slice(-MAX_QUEUE_SIZE);
    }
    if (activeFallbackRef.current) {
      void processNextAudioRef.current();
    }
  }, []);

  const startUniversalVoiceMic = useCallback(
    async (targetMode: "groq" | "local") => {
      setError("");
      engineModeRef.current = targetMode;
      setEngineMode(targetMode);
      groqFailCountRef.current = 0;

      if (!navigator.mediaDevices?.getUserMedia) {
        setError("هذا المتصفح لا يدعم الوصول للمايكروفون.");
        return;
      }

      if (targetMode === "local" && !getLocalWhisperState().isReady) {
        preloadLocalWhisper();
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        streamRef.current = stream;
        pendingAudioRef.current = [];
        preRollRef.current = new Float32Array(0);
        speechChunksRef.current = [];
        speechSampleCountRef.current = 0;
        isSpeakingRef.current = false;
        lastVoiceTimeRef.current = 0;

        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }

        const source = ctx.createMediaStreamSource(stream);
        sourceNodeRef.current = source;

        const processor = ctx.createScriptProcessor(4096, 1, 1);
        processorNodeRef.current = processor;

        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;

        processor.onaudioprocess = (ev: AudioProcessingEvent) => {
          if (!activeFallbackRef.current) return;
          const input = ev.inputBuffer.getChannelData(0);
          const samples16k = downsampleTo16k(input, ctx.sampleRate);

          let sumSq = 0;
          for (let i = 0; i < samples16k.length; i++) {
            sumSq += samples16k[i] * samples16k[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, samples16k.length));
          setMicLevel(Math.min(100, Math.round((rms / 0.12) * 100)));

          const now = performance.now();
          if (rms > RMS_THRESHOLD) {
            lastVoiceTimeRef.current = now;
            if (!isSpeakingRef.current) {
              isSpeakingRef.current = true;
              if (preRollRef.current.length > 0) {
                speechChunksRef.current = [preRollRef.current];
                speechSampleCountRef.current = preRollRef.current.length;
              } else {
                speechChunksRef.current = [];
                speechSampleCountRef.current = 0;
              }
            }
          }

          const isGroq = engineModeRef.current === "groq";
          const maxChunkSamples = isGroq ? GROQ_MAX_CHUNK_SAMPLES : LOCAL_MAX_CHUNK_SAMPLES;
          const silenceFlushMs = isGroq ? GROQ_SILENCE_FLUSH_MS : LOCAL_SILENCE_FLUSH_MS;

          if (isSpeakingRef.current) {
            speechChunksRef.current.push(samples16k);
            speechSampleCountRef.current += samples16k.length;

            const silenceElapsed = now - lastVoiceTimeRef.current;
            if (speechSampleCountRef.current >= maxChunkSamples) {
              const fullPhrase = concatFloat32(speechChunksRef.current);
              const overlap = fullPhrase.slice(Math.max(0, fullPhrase.length - PRE_ROLL_SAMPLES));
              enqueuePhrase(fullPhrase);
              speechChunksRef.current = [overlap];
              speechSampleCountRef.current = overlap.length;
              lastVoiceTimeRef.current = now;
            } else if (silenceElapsed >= silenceFlushMs) {
              if (speechSampleCountRef.current >= MIN_SPEECH_SAMPLES) {
                enqueuePhrase(concatFloat32(speechChunksRef.current));
              }
              speechChunksRef.current = [];
              speechSampleCountRef.current = 0;
              isSpeakingRef.current = false;
              preRollRef.current = samples16k.slice(
                Math.max(0, samples16k.length - PRE_ROLL_SAMPLES)
              );
            }
          } else {
            const combined = concatFloat32([preRollRef.current, samples16k]);
            preRollRef.current =
              combined.length > PRE_ROLL_SAMPLES
                ? combined.slice(combined.length - PRE_ROLL_SAMPLES)
                : combined;
          }
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);

        activeFallbackRef.current = true;
        setIsListening(true);
      } catch (err: any) {
        stopPcmCapture();
        setIsListening(false);
        if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
          setError("يرجى السماح بصلاحية المايكروفون في المتصفح لبدء التسميع.");
        } else {
          setError("تعذر تشغيل المايكروفون. تأكد من توصيل مايكروفون.");
        }
      }
    },
    [stopPcmCapture, enqueuePhrase]
  );

  const startNativeSpeech = useCallback(async () => {
    setError("");
    engineModeRef.current = "native";
    setEngineMode("native");

    const isBrave = await isBraveBrowserDetected();
    if (isBrave) {
      setIsBraveBrowser(true);
      useFallbackModeRef.current = true;
      void startUniversalVoiceMic("local");
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRec();
    recognition.lang = "ar-SA";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onresult = (event: any) => {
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
      setIsListening(false);

      if (code === "not-allowed" || code === "service-not-allowed") {
        setError("يرجى السماح بصلاحية المايكروفون من إعدادات المتصفح.");
      } else if (code === "audio-capture") {
        setError("لم يتم العثور على مايكروفون متصل بالجهاز.");
      } else {
        useFallbackModeRef.current = true;
        void startUniversalVoiceMic("local");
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
    } catch {
      useFallbackModeRef.current = true;
      void startUniversalVoiceMic("local");
    }
  }, [stopNativeSpeech, startUniversalVoiceMic]);

  const startListening = useCallback(async () => {
    stopListening();
    setError("");

    if (groqAvailableRef.current === null) {
      groqAvailableRef.current = await checkGroqProxyReady(voiceProxyUrl);
    }

    if (groqAvailableRef.current) {
      void startUniversalVoiceMic("groq");
      return;
    }

    const isBrave = await isBraveBrowserDetected();
    if (isBrave) {
      setIsBraveBrowser(true);
    }

    if (useFallbackModeRef.current || !isNativeSupported || isBrave) {
      void startUniversalVoiceMic("local");
    } else {
      void startNativeSpeech();
    }
  }, [voiceProxyUrl, isNativeSupported, startNativeSpeech, startUniversalVoiceMic, stopListening]);

  const resetTranscript = useCallback(() => {
    setTranscript("");
    setInterimTranscript("");
    setError("");
    pendingAudioRef.current = [];
    speechChunksRef.current = [];
    speechSampleCountRef.current = 0;
    isSpeakingRef.current = false;
  }, []);

  // Keep the persistent singleton worker alive across tab switches
  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    isListening,
    isModelLoading: engineMode === "local" ? whisperState.isLoading : false,
    modelProgress: whisperState.progress,
    modelStatusText: whisperState.statusText,
    isTranscribing,
    transcript,
    interimTranscript,
    micLevel,
    engineMode,
    isBraveBrowser,
    error: error || (engineMode === "local" ? whisperState.error : ""),
    startListening,
    stopListening,
    resetTranscript,
  };
}
