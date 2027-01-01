export interface LocalWhisperState {
  isLoading: boolean;
  isReady: boolean;
  progress: number;
  statusText: string;
  error: string;
}

interface PendingRequest {
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let preloadStarted = false;
let requestCounter = 0;
let cachedIsBrave: boolean | null = null;

const listeners = new Set<(s: LocalWhisperState) => void>();
const pendingRequests = new Map<number, PendingRequest>();

let state: LocalWhisperState = {
  isLoading: false,
  isReady: false,
  progress: 0,
  statusText: "",
  error: "",
};

function setState(patch: Partial<LocalWhisperState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener(state);
  }
}

function rejectAllPending(err: Error): void {
  for (const [id, req] of pendingRequests.entries()) {
    clearTimeout(req.timer);
    req.reject(err);
    pendingRequests.delete(id);
  }
}

function ensureWorker(): Worker {
  if (worker) return worker;

  const instance = new Worker(
    new URL("../workers/whisperWorker.ts", import.meta.url),
    { type: "module" }
  );

  instance.onmessage = (event: MessageEvent) => {
    const { type, progress, stage, text, message, requestId } = event.data || {};

    if (type === "progress") {
      const pct = typeof progress === "number" ? progress : 0;
      setState({
        isLoading: true,
        progress: pct,
        statusText: `جاري تحميل محرك الصوت المحلي: ${pct}%`,
        error: "",
      });
    } else if (type === "status") {
      if (stage === "initializing") {
        setState({
          isLoading: true,
          progress: 99,
          statusText: "جاري تهيئة المعالج الصوتي في الذاكرة...",
        });
      }
    } else if (type === "ready") {
      setState({
        isLoading: false,
        isReady: true,
        progress: 100,
        statusText: "",
        error: "",
      });
    } else if (type === "result") {
      setState({
        isLoading: false,
        isReady: true,
        progress: 100,
        statusText: "",
      });
      if (typeof requestId === "number") {
        const req = pendingRequests.get(requestId);
        if (req) {
          clearTimeout(req.timer);
          pendingRequests.delete(requestId);
          req.resolve(typeof text === "string" ? text.trim() : "");
        }
      }
    } else if (type === "error") {
      const errMsg = message || "تعذر تجهيز محرك الصوت المحلي.";
      if (typeof requestId === "number" && pendingRequests.has(requestId)) {
        const req = pendingRequests.get(requestId)!;
        clearTimeout(req.timer);
        pendingRequests.delete(requestId);
        req.reject(new Error(errMsg));
      } else {
        preloadStarted = false;
        setState({
          isLoading: false,
          statusText: "",
          error: errMsg,
        });
      }
    }
  };

  instance.onerror = (event: ErrorEvent) => {
    const errMsg = event?.message
      ? `خطأ في محرك الصوت المحلي: ${event.message}`
      : "حدث خطأ غير متوقع في محرك الصوت المحلي.";
    rejectAllPending(new Error(errMsg));
    preloadStarted = false;
    setState({
      isLoading: false,
      isReady: false,
      statusText: "",
      error: errMsg,
    });
    try {
      instance.terminate();
    } catch {}
    worker = null;
  };

  worker = instance;
  return instance;
}

export function getLocalWhisperState(): LocalWhisperState {
  return state;
}

export function subscribeLocalWhisper(fn: (s: LocalWhisperState) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => {
    listeners.delete(fn);
  };
}

export function preloadLocalWhisper(): void {
  if (typeof Worker === "undefined") return;
  if (state.isReady || preloadStarted) return;

  preloadStarted = true;
  setState({
    isLoading: true,
    progress: 0,
    statusText: "جاري تحميل محرك الصوت المحلي: 0%",
    error: "",
  });

  try {
    ensureWorker().postMessage({ type: "preload" });
  } catch (err: any) {
    preloadStarted = false;
    setState({
      isLoading: false,
      statusText: "",
      error: err?.message || "تعذر بدء محرك الصوت المحلي.",
    });
  }
}

export function transcribeWithLocalWhisper(
  audio: Float32Array,
  timeoutMs = 25000
): Promise<string> {
  if (typeof Worker === "undefined") {
    return Promise.resolve("");
  }

  return new Promise<string>((resolve, reject) => {
    const requestId = ++requestCounter;
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      resolve("");
    }, timeoutMs);

    pendingRequests.set(requestId, { resolve, reject, timer });

    try {
      const instance = ensureWorker();
      const payload = audio.slice();
      instance.postMessage({ type: "transcribe", audio: payload, requestId }, [
        payload.buffer,
      ]);
    } catch (err: any) {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(err instanceof Error ? err : new Error("تعذر تحليل الصوت."));
    }
  });
}

export async function isBraveBrowserDetected(): Promise<boolean> {
  if (cachedIsBrave !== null) return cachedIsBrave;
  try {
    const brave = (navigator as any)?.brave;
    cachedIsBrave = Boolean(brave && (await brave.isBrave?.()));
  } catch {
    cachedIsBrave = false;
  }
  return cachedIsBrave;
}
