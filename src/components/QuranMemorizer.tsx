import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  BookOpen,
  ChevronDown,
  Headphones,
  Mic,
  CheckSquare,
  Play,
  Pause,
  Square,
  Volume2,
  Check,
  CheckCircle2,
  RotateCcw,
  Eye,
  EyeOff,
  SlidersHorizontal,
  AlertCircle,
  Award,
  Search,
  Sparkles,
} from "lucide-react";
import { SURAHS, RECITERS, getSurahByNumber } from "../data/surahs";
import {
  tokenizeAyahWords,
  alignSpokenWithTarget,
  normalizeQuranicArabic,
  type AlignmentResult,
} from "../utils/quranSpeech";
import { useUniversalArabicSpeech } from "../hooks/useUniversalArabicSpeech";

interface AyahItem {
  numberInSurah: number;
  text: string;
  audio: string;
  tafsir: string;
}

interface QuranMemorizerProps {
  surahNumber: number;
  initialMode?: "memorize" | "recite" | "test" | "review";
  reciterId: string;
  memorizedAyahs: number[];
  recitedAyahsCount?: number;
  reviewedAyahsCount?: number;
  overallProgressPercent?: number;
  onSelectSurah: (surahNumber: number) => void;
  onChangeReciter: (reciterId: string) => void;
  onToggleAyah: (surahNumber: number, ayahNumber: number) => void;
  onMarkRange: (surahNumber: number, fromAyah: number, toAyah: number, memorized: boolean) => void;
  onMarkSurah: (surahNumber: number, memorized: boolean) => void;
  onRecordReview: (surahNumber: number, quality: "mastered" | "needs_practice") => void;
  onRecordRecitedAyah?: (surahNumber: number, ayahNumber: number) => void;
  onRecordReviewedAyahs?: (surahNumber: number, ayahNumbers: number[]) => void;
}

type StudioMode = "memorize" | "recite" | "test" | "review";

const surahCache = new Map<string, AyahItem[]>();

function toArabicDigits(n: number): string {
  return n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

function stripBismillahFromFirstAyah(text: string, surahNumber: number): string {
  if (surahNumber === 1 || surahNumber === 9) return text;
  const prefixes = [
    "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ",
    "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ",
    "بسم الله الرحمن الرحيم ",
  ];
  for (const p of prefixes) {
    if (text.startsWith(p)) return text.slice(p.length).trim();
  }
  return text;
}

function speakArabicWord(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "ar-SA";
    utter.rate = 0.85;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
  }
}

interface QuizQuestion {
  promptAyahNum: number;
  promptText: string;
  correctAyahNum: number;
  correctText: string;
  options: { ayahNum: number; text: string }[];
}

export const QuranMemorizer: React.FC<QuranMemorizerProps> = ({
  surahNumber,
  initialMode = "memorize",
  reciterId,
  memorizedAyahs,
  recitedAyahsCount = 0,
  reviewedAyahsCount = 0,
  overallProgressPercent = 0,
  onSelectSurah,
  onChangeReciter,
  onToggleAyah,
  onMarkRange,
  onMarkSurah,
  onRecordReview,
  onRecordRecitedAyah,
  onRecordReviewedAyahs,
}) => {
  const surahMeta = useMemo(() => getSurahByNumber(surahNumber), [surahNumber]);

  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [reviewHideText, setReviewHideText] = useState(true);
  const [revealedReviewAyahs, setRevealedReviewAyahs] = useState<Record<number, boolean>>({});
  const [reviewFeedback, setReviewFeedback] = useState("");
  const [showTafsir, setShowTafsir] = useState(false);
  const [showSurahPicker, setShowSurahPicker] = useState(false);
  const [showRepeatSettings, setShowRepeatSettings] = useState(false);
  const [surahSearch, setSurahSearch] = useState("");

  // Surah data
  const [ayahs, setAyahs] = useState<AyahItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Range & Repeat Controls
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(Math.min(5, surahMeta.ayahCount));
  const [rangeStartStr, setRangeStartStr] = useState("1");
  const [rangeEndStr, setRangeEndStr] = useState(String(Math.min(5, surahMeta.ayahCount)));
  const [repeatPerAyah, setRepeatPerAyah] = useState<number>(3);
  const [repeatRange, setRepeatRange] = useState<number>(1);
  const [playbackRate, setPlaybackRate] = useState<number>(1);

  // Audio playback state
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ayahRefs = useRef<Record<number, HTMLElement | null>>({});
  const [selectedAyahForActions, setSelectedAyahForActions] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeAyahNum, setActiveAyahNum] = useState<number | null>(null);
  const [ayahRepeatDone, setAyahRepeatDone] = useState(0);
  const [rangeRepeatDone, setRangeRepeatDone] = useState(0);

  // Live Voice Recitation state (Tarteel-style continuous Mushaf recitation)
  const [reciteScope, setReciteScope] = useState<"surah" | "range">("surah");
  const [autoSpeakCorrection, setAutoSpeakCorrection] = useState(true);
  const [hideWordsInRecite, setHideWordsInRecite] = useState(true);
  const [manualRevealedIndices, setManualRevealedIndices] = useState<Set<number>>(new Set());
  const [showMistakesPanel, setShowMistakesPanel] = useState(false);
  const [reciteSeconds, setReciteSeconds] = useState(0);
  const lastSpokenMistakeKeyRef = useRef<string>("");
  const activeWordRef = useRef<HTMLButtonElement | null>(null);

  const surahVocabulary = useMemo(() => {
    const scopeAyahs =
      reciteScope === "surah"
        ? ayahs
        : ayahs.filter(
            (a) =>
              a.numberInSurah >= Math.min(rangeStart, rangeEnd) &&
              a.numberInSurah <= Math.max(rangeStart, rangeEnd)
          );
    const seen = new Set<string>();
    const vocab: string[] = [];
    for (const a of scopeAyahs) {
      for (const word of a.text.split(/\s+/)) {
        const plain = normalizeQuranicArabic(word);
        if (plain && !seen.has(plain)) {
          seen.add(plain);
          vocab.push(plain);
          if (vocab.length >= 500) return vocab;
        }
      }
    }
    return vocab;
  }, [ayahs, reciteScope, rangeStart, rangeEnd]);

  const {
    isListening,
    isModelLoading,
    modelProgress,
    modelStatusText,
    isTranscribing,
    transcript: spokenTranscript,
    interimTranscript,
    micLevel,
    engineMode,
    isBraveBrowser,
    error: speechError,
    startListening: startSpeechEngine,
    stopListening,
    resetTranscript,
  } = useUniversalArabicSpeech(`تلاوة القرآن الكريم، سورة ${surahMeta.name}`, surahVocabulary);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [quizFinished, setQuizFinished] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  // Reset state when surah changes
  useEffect(() => {
    stopListening();
    resetTranscript();
    const initialEnd = Math.min(5, surahMeta.ayahCount);
    setRangeStart(1);
    setRangeEnd(initialEnd);
    setRangeStartStr("1");
    setRangeEndStr(String(initialEnd));
    setManualRevealedIndices(new Set());
    setShowMistakesPanel(false);
    setReciteSeconds(0);
    lastSpokenMistakeKeyRef.current = "";
    setIsPlaying(false);
    setActiveAyahNum(null);
    setAyahRepeatDone(0);
    setRangeRepeatDone(0);
    setQuizIndex(0);
    setQuizScore(0);
    setSelectedOption(null);
    setQuizFinished(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
    }
  }, [surahNumber, surahMeta.ayahCount, stopListening, resetTranscript]);

  // Stop mic when leaving recite mode
  useEffect(() => {
    if (mode !== "recite") {
      stopListening();
    }
  }, [mode, stopListening]);

  // Fetch Surah text + audio + tafsir
  useEffect(() => {
    const cacheKey = `${surahNumber}_${reciterId}`;
    const cached = surahCache.get(cacheKey);
    if (cached) {
      setAyahs(cached);
      setLoading(false);
      setError("");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError("");

    const url = `https://api.alquran.cloud/v1/surah/${surahNumber}/editions/quran-uthmani,${reciterId},ar.muyassar`;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error("Network error");
        return res.json();
      })
      .then((json) => {
        if (cancelled) return;
        const editions = json?.data;
        if (!Array.isArray(editions) || editions.length < 2) {
          throw new Error("Invalid API response");
        }
        const textEdition = editions[0]?.ayahs || [];
        const audioEdition = editions[1]?.ayahs || [];
        const tafsirEdition = editions[2]?.ayahs || [];

        const merged: AyahItem[] = textEdition.map((a: any, idx: number) => ({
          numberInSurah: a.numberInSurah,
          text:
            a.numberInSurah === 1
              ? stripBismillahFromFirstAyah(a.text, surahNumber)
              : a.text,
          audio: audioEdition[idx]?.audio || "",
          tafsir: tafsirEdition[idx]?.text || "",
        }));

        surahCache.set(cacheKey, merged);
        setAyahs(merged);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError("تعذر تحميل السورة حالياً. يرجى التحقق من الاتصال بالإنترنت والمحاولة مجدداً.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [surahNumber, reciterId]);

  // Audio playback helpers
  const playAyah = useCallback(
    (ayahNum: number) => {
      const target = ayahs.find((a) => a.numberInSurah === ayahNum);
      if (!target || !target.audio || !audioRef.current) return;

      audioRef.current.src = target.audio;
      audioRef.current.playbackRate = playbackRate;
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          setActiveAyahNum(ayahNum);
          const el = ayahRefs.current[ayahNum];
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }
        })
        .catch(() => {
          setIsPlaying(false);
        });
    },
    [ayahs, playbackRate]
  );

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const handleAudioEnded = useCallback(() => {
    if (activeAyahNum === null) return;

    if (mode === "recite") {
      setIsPlaying(false);
      setActiveAyahNum(null);
      return;
    }

    if (ayahRepeatDone + 1 < repeatPerAyah) {
      setAyahRepeatDone((c) => c + 1);
      playAyah(activeAyahNum);
      return;
    }

    setAyahRepeatDone(0);
    const effectiveStart = Math.min(rangeStart, rangeEnd);
    const effectiveEnd = Math.max(rangeStart, rangeEnd);

    if (activeAyahNum < effectiveEnd) {
      playAyah(activeAyahNum + 1);
      return;
    }

    if (repeatRange === 0 || rangeRepeatDone + 1 < repeatRange) {
      setRangeRepeatDone((c) => c + 1);
      playAyah(effectiveStart);
      return;
    }

    setIsPlaying(false);
    setAyahRepeatDone(0);
    setRangeRepeatDone(0);
  }, [
    activeAyahNum,
    ayahRepeatDone,
    repeatPerAyah,
    rangeStart,
    rangeEnd,
    repeatRange,
    rangeRepeatDone,
    playAyah,
    mode,
  ]);

  const handleTogglePlayRange = () => {
    if (isPlaying) {
      audioRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    const effectiveStart = Math.min(rangeStart, rangeEnd);
    setAyahRepeatDone(0);
    setRangeRepeatDone(0);
    playAyah(effectiveStart);
  };

  const handleStopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
    setActiveAyahNum(null);
    setAyahRepeatDone(0);
    setRangeRepeatDone(0);
  };

  // ─── Tarteel-Style Continuous Live Voice Recitation Logic ──────────────────
  const reciteAyahs = useMemo(() => {
    if (reciteScope === "surah") return ayahs;
    const s = Math.min(rangeStart, rangeEnd);
    const e = Math.max(rangeStart, rangeEnd);
    return ayahs.filter((a) => a.numberInSurah >= s && a.numberInSurah <= e);
  }, [ayahs, reciteScope, rangeStart, rangeEnd]);

  const { targetWords, ayahWordOffsets, tokenizedByAyah } = useMemo(() => {
    const tokens: ReturnType<typeof tokenizeAyahWords> = [];
    const offsets: Record<number, number> = {};
    const byAyah: Record<number, ReturnType<typeof tokenizeAyahWords>> = {};
    for (const a of reciteAyahs) {
      offsets[a.numberInSurah] = tokens.length;
      const words = tokenizeAyahWords(a.text, a.numberInSurah);
      byAyah[a.numberInSurah] = words;
      for (const w of words) {
        tokens.push({ ...w, index: tokens.length });
      }
    }
    return { targetWords: tokens, ayahWordOffsets: offsets, tokenizedByAyah: byAyah };
  }, [reciteAyahs]);

  const fullCombinedTranscript = useMemo(
    () => `${spokenTranscript} ${interimTranscript}`.trim(),
    [spokenTranscript, interimTranscript]
  );

  const alignment: AlignmentResult = useMemo(
    () => alignSpokenWithTarget(targetWords, fullCombinedTranscript),
    [targetWords, fullCombinedTranscript]
  );

  // Live timer while listening
  useEffect(() => {
    if (!isListening) return;
    const timer = setInterval(() => {
      setReciteSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isListening]);

  // Smooth auto-scroll to active word as user recites
  useEffect(() => {
    if (mode === "recite" && isListening && activeWordRef.current) {
      activeWordRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [alignment.currentIndex, mode, isListening]);

  // Automatically record recited & memorized ayahs as the user completes each ayah by voice
  const autoRecordedAyahsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (mode !== "recite" || !onRecordRecitedAyah || reciteAyahs.length === 0) return;
    for (const a of reciteAyahs) {
      const words = tokenizedByAyah[a.numberInSurah] || [];
      if (words.length === 0) continue;
      const offset = ayahWordOffsets[a.numberInSurah] ?? 0;
      const ayahEndIndex = offset + words.length;
      if (alignment.currentIndex >= ayahEndIndex) {
        const key = `${surahNumber}_${a.numberInSurah}`;
        if (!autoRecordedAyahsRef.current.has(key)) {
          autoRecordedAyahsRef.current.add(key);
          onRecordRecitedAyah(surahNumber, a.numberInSurah);
        }
      }
    }
  }, [alignment.currentIndex, ayahWordOffsets, mode, onRecordRecitedAyah, reciteAyahs, surahNumber, tokenizedByAyah]);

  // Auto-speak correction when a mistake is confirmed in final transcript
  useEffect(() => {
    if (!autoSpeakCorrection || mode !== "recite" || !spokenTranscript.trim()) return;
    const finalAlignment = alignSpokenWithTarget(targetWords, spokenTranscript);
    if (finalAlignment.hasActiveError && finalAlignment.currentIndex < targetWords.length) {
      const expectedWord = targetWords[finalAlignment.currentIndex];
      const key = `${surahNumber}_${expectedWord.index}_${finalAlignment.activeErrorSpoken}`;
      if (lastSpokenMistakeKeyRef.current !== key) {
        lastSpokenMistakeKeyRef.current = key;
        speakArabicWord(expectedWord.original);
      }
    }
  }, [spokenTranscript, targetWords, surahNumber, autoSpeakCorrection, mode]);

  const startListening = useCallback(() => {
    handleStopAudio();
    startSpeechEngine();
  }, [startSpeechEngine]);

  const resetReciteSession = () => {
    stopListening();
    resetTranscript();
    autoRecordedAyahsRef.current.clear();
    setManualRevealedIndices(new Set());
    setReciteSeconds(0);
    setShowMistakesPanel(false);
    lastSpokenMistakeKeyRef.current = "";
  };

  const formatTimer = (secs: number) => {
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    return `${mm}:${ss}`;
  };

  // Quiz generator
  const quizQuestions = useMemo<QuizQuestion[]>(() => {
    if (ayahs.length < 2) return [];
    const effectiveStart = Math.max(1, Math.min(rangeStart, rangeEnd));
    const effectiveEnd = Math.min(ayahs.length, Math.max(rangeStart, rangeEnd));
    const pool = ayahs.filter(
      (a) => a.numberInSurah >= effectiveStart && a.numberInSurah < effectiveEnd
    );
    const source = pool.length >= 1 ? pool : ayahs.slice(0, ayahs.length - 1);
    const selected = source.slice(0, 10);

    return selected.map((promptAyah) => {
      const correct = ayahs.find((a) => a.numberInSurah === promptAyah.numberInSurah + 1) || ayahs[0];
      const distractors = ayahs
        .filter((a) => a.numberInSurah !== correct.numberInSurah && a.numberInSurah !== promptAyah.numberInSurah)
        .sort(() => 0.5 - Math.random())
        .slice(0, 3);

      const options = [
        { ayahNum: correct.numberInSurah, text: correct.text },
        ...distractors.map((d) => ({ ayahNum: d.numberInSurah, text: d.text })),
      ].sort(() => 0.5 - Math.random());

      return {
        promptAyahNum: promptAyah.numberInSurah,
        promptText: promptAyah.text,
        correctAyahNum: correct.numberInSurah,
        correctText: correct.text,
        options,
      };
    });
  }, [ayahs, rangeStart, rangeEnd]);

  const memorizedSet = useMemo(() => new Set(memorizedAyahs), [memorizedAyahs]);
  const surahProgressPct = Math.round((memorizedAyahs.length / surahMeta.ayahCount) * 100);

  const filteredSurahs = useMemo(() => {
    const q = surahSearch.trim();
    if (!q) return SURAHS;
    return SURAHS.filter((s) => s.name.includes(q) || s.number.toString() === q);
  }, [surahSearch]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px", width: "100%" }}>
      <audio ref={audioRef} onEnded={handleAudioEnded} />

      {/* ── Top Surah Header ── */}
      <div className="card" style={surfaceCardStyle}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
            <button
              onClick={() => setShowSurahPicker((v) => !v)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 16px",
                borderRadius: "14px",
                border: "1px solid var(--brand)",
                backgroundColor: "var(--brand-light)",
                color: "var(--brand)",
                fontWeight: "800",
                fontSize: "16px",
                cursor: "pointer",
                fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
              }}
            >
              <BookOpen size={18} />
              <span>سورة {surahMeta.name}</span>
              <ChevronDown size={16} />
            </button>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <span style={badgeStyle}>{surahMeta.revelationType}</span>
              <span style={badgeStyle}>{surahMeta.ayahCount} آية</span>
              <span style={badgeStyle}>الجزء {surahMeta.juz}</span>
              <span
                style={{
                  ...badgeStyle,
                  backgroundColor: surahProgressPct === 100 ? "var(--brand)" : "var(--gold-light)",
                  color: surahProgressPct === 100 ? "#fff" : "var(--gold)",
                }}
              >
                المحفوظ: {memorizedAyahs.length}/{surahMeta.ayahCount} ({surahProgressPct}%)
              </span>
            </div>
          </div>

          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <Volume2 size={16} color="var(--text-muted)" />
              <select
                value={reciterId}
                onChange={(e) => onChangeReciter(e.target.value)}
                style={selectControlStyle}
                title="اختر القارئ"
              >
                {RECITERS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => onMarkSurah(surahNumber, surahProgressPct < 100)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "9px 14px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: surahProgressPct === 100 ? "var(--bg-accent)" : "var(--brand)",
                color: surahProgressPct === 100 ? "var(--text-main)" : "#fff",
                fontSize: "12px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              <Check size={15} />
              <span>{surahProgressPct === 100 ? "إلغاء حفظ السورة" : "إتمام حفظ السورة"}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Surah Picker */}
        {showSurahPicker && (
          <div style={{ marginTop: "16px", paddingTop: "16px", borderTop: "1px solid var(--bg-accent)" }}>
            <div style={{ position: "relative", marginBottom: "12px" }}>
              <Search size={16} style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input
                type="text"
                value={surahSearch}
                onChange={(e) => setSurahSearch(e.target.value)}
                placeholder="ابحث باسم السورة أو رقمها (مثال: الكهف، الملك، 36)..."
                style={{
                  width: "100%",
                  padding: "10px 38px 10px 14px",
                  borderRadius: "12px",
                  border: "1px solid var(--bg-accent)",
                  backgroundColor: "var(--bg-primary)",
                  color: "var(--text-main)",
                  fontSize: "14px",
                }}
              />
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))",
                gap: "8px",
                maxHeight: "240px",
                overflowY: "auto",
                padding: "4px",
              }}
            >
              {filteredSurahs.map((s) => (
                <button
                  key={s.number}
                  onClick={() => {
                    onSelectSurah(s.number);
                    setShowSurahPicker(false);
                    setSurahSearch("");
                  }}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    border: s.number === surahNumber ? "2px solid var(--brand)" : "1px solid var(--bg-accent)",
                    backgroundColor: s.number === surahNumber ? "var(--brand-light)" : "var(--bg-primary)",
                    color: "var(--text-main)",
                    fontSize: "13px",
                    fontWeight: "700",
                    cursor: "pointer",
                    textAlign: "right",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span>{s.number}. {s.name}</span>
                  <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>{s.ayahCount}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Automatic Progress Summary Strip */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
            marginTop: "14px",
            padding: "12px 14px",
            borderRadius: "14px",
            backgroundColor: "var(--bg-primary)",
            border: "1px solid var(--bg-accent)",
          }}
        >
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)", fontWeight: "700" }}>المحفوظ بالسورة</div>
            <div style={{ fontSize: "15px", fontWeight: "800", color: "var(--brand)" }}>
              {memorizedAyahs.length} / {surahMeta.ayahCount} آية
            </div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)", fontWeight: "700" }}>المُسمَّع بالصوت</div>
            <div style={{ fontSize: "15px", fontWeight: "800", color: "var(--brand)" }}>
              {recitedAyahsCount} آية
            </div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)", fontWeight: "700" }}>المُراجَع</div>
            <div style={{ fontSize: "15px", fontWeight: "800", color: "var(--gold)" }}>
              {reviewedAyahsCount} آية
            </div>
          </div>
          <div>
            <div style={{ fontSize: "11px", color: "var(--text-muted)", fontWeight: "700" }}>التقدم الإجمالي</div>
            <div style={{ fontSize: "15px", fontWeight: "800", color: "var(--brand)" }}>
              {overallProgressPercent}%
            </div>
          </div>
        </div>

        {/* Clear 4-Mode Tabs */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: "10px",
            marginTop: "14px",
          }}
        >
          {[
            {
              id: "memorize",
              title: "الاستماع والحفظ",
              desc: "قراءة وتكرار الآيات بصوت القارئ",
              Icon: Headphones,
            },
            {
              id: "recite",
              title: "التسميع الصوتي المباشر",
              desc: "تسميع بالمايك وتصحيح لحظي كلمة بكلمة",
              Icon: Mic,
            },
            {
              id: "test",
              title: "اختبار الإكمال",
              desc: "اختر الآية التالية لتثبيت الحفظ",
              Icon: CheckSquare,
            },
            {
              id: "review",
              title: "مراجعة",
              desc: "مراجعة المحفوظ وتثبيته بالتكرار المتباعد",
              Icon: RotateCcw,
            },
          ].map(({ id, title, desc, Icon }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                onClick={() => setMode(id as StudioMode)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "12px",
                  padding: "12px 14px",
                  borderRadius: "14px",
                  border: active ? "2px solid var(--brand)" : "1px solid var(--bg-accent)",
                  backgroundColor: active ? "var(--brand)" : "var(--bg-primary)",
                  color: active ? "#fff" : "var(--text-main)",
                  textAlign: "right",
                  cursor: "pointer",
                  transition: "var(--transition)",
                }}
              >
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "10px",
                    backgroundColor: active ? "rgba(255,255,255,0.18)" : "var(--brand-light)",
                    color: active ? "#fff" : "var(--brand)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <Icon size={18} />
                </div>
                <div>
                  <div style={{ fontSize: "13px", fontWeight: "800" }}>{title}</div>
                  <div style={{ fontSize: "11px", opacity: active ? 0.88 : 0.72, marginTop: "2px" }}>{desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Main Body ── */}
      {loading ? (
        <div className="card" style={{ ...surfaceCardStyle, padding: "48px 20px", textAlign: "center" }}>
          <p style={{ fontSize: "16px", fontWeight: "700", color: "var(--brand)" }}>
            جاري تحميل آيات سورة {surahMeta.name}...
          </p>
        </div>
      ) : error ? (
        <div className="card" style={{ ...surfaceCardStyle, padding: "36px 20px", textAlign: "center" }}>
          <p style={{ fontSize: "15px", fontWeight: "700", color: "var(--color-error)" }}>{error}</p>
        </div>
      ) : mode === "recite" ? (
        /* ═══════════════════════════════════════════════════════════════════════
           MODE 2: TARTEEL-STYLE CONTINUOUS MUSHAF VOICE RECITATION
           ═══════════════════════════════════════════════════════════════════════ */
        <div style={{ display: "flex", flexDirection: "column", gap: "14px", paddingBottom: "24px" }}>
          {/* Top Scope & Helper Bar */}
          <div className="card" style={surfaceCardStyle}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  onClick={() => {
                    resetReciteSession();
                    setReciteScope("surah");
                  }}
                  style={{
                    ...secondaryPillBtnStyle,
                    borderColor: reciteScope === "surah" ? "var(--brand)" : "var(--bg-accent)",
                    backgroundColor: reciteScope === "surah" ? "var(--brand)" : "var(--bg-primary)",
                    color: reciteScope === "surah" ? "#fff" : "var(--text-main)",
                  }}
                >
                  <span>السورة كاملة ({surahMeta.ayahCount} آية)</span>
                </button>
                <button
                  onClick={() => {
                    resetReciteSession();
                    setReciteScope("range");
                  }}
                  style={{
                    ...secondaryPillBtnStyle,
                    borderColor: reciteScope === "range" ? "var(--brand)" : "var(--bg-accent)",
                    backgroundColor: reciteScope === "range" ? "var(--brand)" : "var(--bg-primary)",
                    color: reciteScope === "range" ? "#fff" : "var(--text-main)",
                  }}
                >
                  <span>نطاق محدد ({Math.min(rangeStart, rangeEnd)}–{Math.max(rangeStart, rangeEnd)})</span>
                </button>
              </div>

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                <button
                  onClick={() => setAutoSpeakCorrection((v) => !v)}
                  style={{
                    ...secondaryPillBtnStyle,
                    borderColor: autoSpeakCorrection ? "var(--brand)" : "var(--bg-accent)",
                    color: autoSpeakCorrection ? "var(--brand)" : "var(--text-muted)",
                  }}
                >
                  <Volume2 size={15} />
                  <span>نطق التصحيح تلقائياً: {autoSpeakCorrection ? "مفعل" : "متوقف"}</span>
                </button>

                <span style={{ fontSize: "13px", fontWeight: "800", color: alignment.accuracy >= 85 ? "var(--brand)" : "#DC2626" }}>
                  الدقة: {alignment.accuracy}%
                </span>
              </div>
            </div>

            {isBraveBrowser && engineMode === "local" && (
              <div
                style={{
                  marginTop: "10px",
                  padding: "10px 12px",
                  borderRadius: "10px",
                  backgroundColor: "var(--gold-light)",
                  border: "1px solid var(--gold-mid)",
                  fontSize: "12px",
                  fontWeight: "700",
                  color: "var(--text-main)",
                }}
              >
                متصفح Brave يحجب التعرف الصوتي السحابي الفوري، لذا تم تفعيل المحرك المحلي تلقائياً. لاستجابة لحظية (أقل من 100ms)، يمكنك فتح الموقع في Chrome أو Edge أو Safari.
              </div>
            )}

            {isListening &&
              (engineMode === "gemini-live" || engineMode === "groq" || engineMode === "local" ? (
                <div
                  style={{
                    marginTop: "10px",
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    fontSize: "12px",
                    color: "var(--text-muted)",
                    fontWeight: "700",
                  }}
                >
                  <span>
                    {engineMode === "gemini-live"
                      ? "مستوى صوت المايك (البث المباشر Gemini Live):"
                      : engineMode === "groq"
                      ? "مستوى صوت المايك (محرك Groq السريع):"
                      : "مستوى صوت المايك (محرك محلي):"}
                  </span>
                  <div style={{ flex: 1, maxWidth: "180px", height: "8px", borderRadius: "99px", backgroundColor: "var(--bg-accent)", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${micLevel}%`,
                        height: "100%",
                        backgroundColor: micLevel > 12 ? "#22C55E" : "var(--gold)",
                        transition: "width 0.1s linear",
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div
                  style={{
                    marginTop: "10px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "12px",
                    color: "var(--brand)",
                    fontWeight: "700",
                  }}
                >
                  <span
                    style={{
                      width: "9px",
                      height: "9px",
                      borderRadius: "50%",
                      backgroundColor: "#22C55E",
                      boxShadow: "0 0 0 4px rgba(34, 197, 94, 0.22)",
                      display: "inline-block",
                    }}
                  />
                  <span>الميكروفون نشط — التسميع الفوري المباشر</span>
                </div>
              ))}

            {isModelLoading && (
              <div
                style={{
                  marginTop: "12px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  backgroundColor: "var(--brand-xlight)",
                  border: "1px solid var(--brand-light)",
                  fontSize: "13px",
                  fontWeight: "700",
                  color: "var(--brand)",
                }}
              >
                <div>
                  {modelStatusText || `جاري تحميل محرك الصوت المحلي: ${modelProgress}%`}
                </div>
                <div style={{ width: "100%", height: "6px", borderRadius: "99px", backgroundColor: "var(--bg-accent)", marginTop: "8px", overflow: "hidden" }}>
                  <div style={{ width: `${modelProgress}%`, height: "100%", backgroundColor: "var(--brand)", transition: "width 0.2s ease" }} />
                </div>
              </div>
            )}

            {isTranscribing && !isModelLoading && (
              <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--brand)", fontWeight: "700" }}>
                جاري مطابقة تلاوتك...
              </div>
            )}

            {speechError && (
              <div
                style={{
                  marginTop: "12px",
                  padding: "12px 14px",
                  borderRadius: "12px",
                  backgroundColor: "#FEE2E2",
                  color: "#991B1B",
                  fontSize: "13px",
                  fontWeight: "700",
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                <AlertCircle size={18} />
                <span>{speechError}</span>
              </div>
            )}

            {/* Live Transcript Strip */}
            <div
              style={{
                marginTop: "12px",
                padding: "10px 14px",
                borderRadius: "12px",
                backgroundColor: isListening ? "var(--brand-xlight)" : "var(--bg-primary)",
                border: isListening ? "1px solid var(--brand)" : "1px dashed var(--bg-accent)",
                fontSize: "13px",
                color: "var(--text-muted)",
              }}
            >
              <strong style={{ color: "var(--brand)" }}>ما تنطقه الآن: </strong>
              {spokenTranscript || interimTranscript ? (
                <>
                  <span style={{ color: "var(--text-main)", fontWeight: "700" }}>{spokenTranscript}</span>{" "}
                  <span style={{ opacity: 0.7 }}>{interimTranscript}</span>
                </>
              ) : (
                <span>
                  {isListening
                    ? "اقرأ الآيات متتالية — لن تُكتب الكلمة إلا عند نطقها الصحيح، وإذا أخطأت أعد قراءتها فتُصحَّح فوراً."
                    : "اضغط زر المايكروفون بالأسفل وابدأ التسميع — لن تُكتب الكلمة إلا عند نطقها الصحيح، وإذا أخطأت أعد قراءتها فتُصحَّح فوراً."}
                </span>
              )}
            </div>
          </div>

          {/* Clean Non-Overlapping Recitation Control Bar (right above Mushaf) */}
          <div
            className="card"
            style={{
              ...surfaceCardStyle,
              padding: "12px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <button
                onClick={() => (isListening ? stopListening() : startListening())}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "10px 18px",
                  borderRadius: "999px",
                  border: "none",
                  backgroundColor: isListening ? "#22C55E" : "var(--brand)",
                  color: "#fff",
                  fontSize: "13px",
                  fontWeight: "800",
                  cursor: "pointer",
                  boxShadow: "0 4px 12px rgba(17, 91, 61, 0.25)",
                }}
                title={isListening ? "إيقاف التسميع" : "ابدأ التسميع بصوتك"}
              >
                {isListening ? <Square size={16} fill="#fff" /> : <Mic size={18} />}
                <span>{isListening ? "إيقاف التسميع" : "ابدأ التسميع بصوتك"}</span>
              </button>

              <button
                onClick={() => setHideWordsInRecite((v) => !v)}
                style={secondaryPillBtnStyle}
                title={hideWordsInRecite ? "إظهار النص" : "إخفاء النص"}
              >
                {hideWordsInRecite ? <Eye size={15} /> : <EyeOff size={15} />}
                <span>{hideWordsInRecite ? "إظهار" : "إخفاء"}</span>
              </button>

              <button
                onClick={resetReciteSession}
                style={secondaryPillBtnStyle}
                title="إعادة التسميع"
              >
                <RotateCcw size={15} />
                <span>إعادة</span>
              </button>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <button
                onClick={() => setShowMistakesPanel((v) => !v)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "7px 12px",
                  borderRadius: "999px",
                  border: "1px solid var(--bg-accent)",
                  backgroundColor: alignment.mistakes.length > 0 ? "#FEE2E2" : "var(--bg-primary)",
                  color: alignment.mistakes.length > 0 ? "#DC2626" : "var(--text-main)",
                  fontSize: "12px",
                  fontWeight: "800",
                  cursor: "pointer",
                }}
              >
                <span>الأخطاء: {alignment.mistakes.length}</span>
              </button>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 10px",
                  borderRadius: "999px",
                  backgroundColor: "var(--bg-primary)",
                  border: "1px solid var(--bg-accent)",
                  fontSize: "13px",
                  fontWeight: "800",
                  color: "var(--text-main)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <span
                  style={{
                    width: "8px",
                    height: "8px",
                    borderRadius: "50%",
                    backgroundColor: isListening ? "#EF4444" : "var(--text-muted)",
                  }}
                />
                <span>{formatTimer(reciteSeconds)}</span>
              </div>
            </div>
          </div>

          {/* Retry Guidance Callout when active word doesn't match */}
          {alignment.hasActiveError && isListening && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: "12px",
                backgroundColor: "#FEE2E2",
                border: "1px solid #FCA5A5",
                color: "#991B1B",
                fontSize: "13px",
                fontWeight: "700",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <AlertCircle size={17} />
              <span>
                نطق غير مطابق — أعد قراءة الكلمة الحالية لتظهر الآية تلقائياً، أو اضغط على موضع الكلمة لسماع نطقها الصحيح.
              </span>
            </div>
          )}

          {/* Continuous Mushaf Sheet */}
          <div
            className="card"
            style={{
              padding: "28px 24px",
              borderRadius: "22px",
              backgroundColor: "var(--bg-card)",
              border: "1.5px solid var(--bg-accent)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            {/* Ornamental Surah Banner */}
            <div
              style={{
                textAlign: "center",
                padding: "12px 16px",
                borderRadius: "14px",
                border: "1.5px solid var(--gold-mid)",
                backgroundColor: "var(--gold-light)",
                color: "var(--brand)",
                fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                fontSize: "24px",
                fontWeight: "bold",
                marginBottom: "14px",
              }}
            >
              سورة {surahMeta.name}
            </div>

            {surahNumber !== 1 && surahNumber !== 9 && (
              <div
                style={{
                  textAlign: "center",
                  fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                  fontSize: "22px",
                  color: "var(--text-main)",
                  marginBottom: "20px",
                }}
              >
                بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
              </div>
            )}

            {/* Continuous Mushaf Lines with Horizontal Guide Lines */}
            <div
              style={{
                fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                fontSize: "26px",
                lineHeight: "2.65",
                textAlign: "justify",
                direction: "rtl",
                backgroundImage: "repeating-linear-gradient(to bottom, transparent 0, transparent calc(2.65em - 1px), var(--bg-accent) calc(2.65em - 1px), var(--bg-accent) 2.65em)",
                padding: "6px 4px",
              }}
            >
              {reciteAyahs.map((ayah) => {
                const startOffset = ayahWordOffsets[ayah.numberInSurah] ?? 0;
                const words = tokenizedByAyah[ayah.numberInSurah] || [];

                return (
                  <React.Fragment key={ayah.numberInSurah}>
                    {words.map((word, wIdx) => {
                      const globalIdx = startOffset + wIdx;
                      const status = alignment.statuses[globalIdx] || "pending";
                      const isLatestMatch = globalIdx === alignment.lastMatchedIndex;
                      const isCurrentTarget = globalIdx === alignment.currentIndex;
                      const isManuallyRevealed = manualRevealedIndices.has(globalIdx);
                      const shouldShowText =
                        !hideWordsInRecite ||
                        status === "correct" ||
                        isManuallyRevealed;

                      let bg = "transparent";
                      let color = "var(--text-main)";
                      let borderBottom = "none";

                      const isErrorChip =
                        isCurrentTarget && status === "wrong" && !isManuallyRevealed;

                      if (isLatestMatch) {
                        bg = "rgba(34, 197, 94, 0.22)";
                        color = "#15803D";
                      } else if (isErrorChip) {
                        bg = "rgba(239, 68, 68, 0.14)";
                        color = "#DC2626";
                        borderBottom = "2px dashed #EF4444";
                      } else if (isCurrentTarget && isListening) {
                        borderBottom = "2px dashed var(--gold)";
                      }

                      return (
                        <React.Fragment key={globalIdx}>
                          <button
                            ref={isCurrentTarget ? activeWordRef : null}
                            type="button"
                            onClick={() => {
                              if (!shouldShowText) {
                                setManualRevealedIndices((prev) => {
                                  const next = new Set(prev);
                                  next.add(globalIdx);
                                  return next;
                                });
                              } else {
                                speakArabicWord(word.original);
                              }
                            }}
                            style={{
                              display: "inline",
                              padding: isErrorChip ? "2px 8px" : "1px 5px",
                              margin: "0 2px",
                              borderRadius: isErrorChip ? "999px" : "6px",
                              border: "none",
                              borderBottom,
                              backgroundColor: bg,
                              color: isErrorChip
                                ? "#DC2626"
                                : shouldShowText
                                ? color
                                : "transparent",
                              fontFamily: isErrorChip ? "inherit" : "inherit",
                              fontSize: isErrorChip ? "14px" : "inherit",
                              fontWeight: isErrorChip ? 800 : "inherit",
                              lineHeight: "inherit",
                              cursor: "pointer",
                              userSelect: "none",
                              transition: "background-color 0.15s ease",
                            }}
                            title={
                              shouldShowText
                                ? "اضغط للاستماع لنطق الكلمة"
                                : "كلمة مخفية — اضغط لكشفها"
                            }
                          >
                            {isErrorChip ? "أعد النطق" : word.original}
                          </button>{" "}
                        </React.Fragment>
                      );
                    })}
                    {/* Ayah Number Medallion always visible on Mushaf */}
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color: "var(--gold)",
                        fontSize: "20px",
                        margin: "0 6px",
                        verticalAlign: "middle",
                      }}
                    >
                      ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                    </span>{" "}
                  </React.Fragment>
                );
              })}
            </div>

            {/* Surah / Range Completed Banner */}
            {alignment.isComplete && targetWords.length > 0 && (
              <div
                style={{
                  marginTop: "20px",
                  padding: "16px",
                  borderRadius: "16px",
                  backgroundColor: "var(--brand-light)",
                  border: "1px solid var(--brand)",
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "var(--brand)", fontWeight: "800", fontSize: "15px" }}>
                  <Award size={22} />
                  <span>
                    ما شاء الله! أتممت التسميع بدقة {alignment.accuracy}%.
                  </span>
                </div>
                <button
                  onClick={() => {
                    if (reciteScope === "surah") {
                      onMarkSurah(surahNumber, true);
                      onRecordReview(surahNumber, "mastered");
                    } else {
                      onMarkRange(surahNumber, rangeStart, rangeEnd, true);
                    }
                  }}
                  style={{
                    padding: "9px 16px",
                    borderRadius: "10px",
                    border: "none",
                    backgroundColor: "var(--brand)",
                    color: "#fff",
                    fontSize: "13px",
                    fontWeight: "700",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <CheckCircle2 size={16} />
                  <span>حفظ الإنجاز وتسجيل المراجعة</span>
                </button>
              </div>
            )}
          </div>

          {/* Expandable Mistakes Drawer */}
          {showMistakesPanel && alignment.mistakes.length > 0 && (
            <div
              className="card"
              style={{
                padding: "16px",
                borderRadius: "18px",
                backgroundColor: "#FEF2F2",
                border: "1px solid #FECACA",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#991B1B", fontWeight: "800", fontSize: "14px" }}>
                <AlertCircle size={17} />
                <span>سجل الأخطاء ({alignment.mistakes.length}):</span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
                {alignment.mistakes.slice(-8).map((m, i) => (
                  <div
                    key={`${m.index}_${i}`}
                    style={{
                      padding: "8px 12px",
                      borderRadius: "10px",
                      backgroundColor: "#FFFFFF",
                      border: "1px solid #FCA5A5",
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                      fontSize: "13px",
                    }}
                  >
                    <div>
                      <div style={{ color: "#991B1B", fontWeight: "700" }}>
                        آية {m.ayahNumber || 1} — نطقت: {m.spoken}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => speakArabicWord(m.expected)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: "8px",
                        border: "1px solid #115B3D",
                        backgroundColor: "#EAF5EE",
                        color: "#115B3D",
                        fontSize: "12px",
                        fontWeight: "700",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Volume2 size={14} />
                      <span>انطق الصحيح</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      ) : mode === "test" ? (
        /* ═══════════════════════════════════════════════════════════════════════
           MODE 3: QUIZ MODE
           ═══════════════════════════════════════════════════════════════════════ */
        <div className="card" style={surfaceCardStyle}>
          {quizQuestions.length === 0 ? (
            <p style={{ textAlign: "center", color: "var(--text-muted)" }}>
              هذه السورة أو النطاق قصير جداً للاختبار. اختر نطاقاً من آيتين على الأقل.
            </p>
          ) : quizFinished ? (
            <div style={{ textAlign: "center", padding: "24px 10px" }}>
              <div style={{ display: "inline-flex", padding: "16px", borderRadius: "50%", backgroundColor: "var(--brand-light)", color: "var(--brand)", marginBottom: "12px" }}>
                <Award size={36} />
              </div>
              <h3 style={{ color: "var(--brand)", fontSize: "22px", marginBottom: "8px" }}>
                نتيجتك: {quizScore} من {quizQuestions.length}
              </h3>
              <p style={{ color: "var(--text-muted)", marginBottom: "18px" }}>
                {quizScore === quizQuestions.length
                  ? "ممتاز! حفظ متقن ما شاء الله."
                  : "أحسنت! استمر في التكرار والتسميع لتثبيت الآيات."}
              </p>
              <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                <button
                  onClick={() => {
                    setQuizIndex(0);
                    setQuizScore(0);
                    setSelectedOption(null);
                    setQuizFinished(false);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "10px 20px",
                    borderRadius: "12px",
                    border: "none",
                    backgroundColor: "var(--brand)",
                    color: "#fff",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  <RotateCcw size={16} />
                  <span>إعادة الاختبار</span>
                </button>
                {quizScore >= Math.ceil(quizQuestions.length * 0.7) && (
                  <button
                    onClick={() => {
                      onRecordReview(surahNumber, "mastered");
                      setMode("memorize");
                    }}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "10px 20px",
                      borderRadius: "12px",
                      border: "1px solid var(--gold)",
                      backgroundColor: "var(--gold-light)",
                      color: "var(--gold)",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                  >
                    <Check size={16} />
                    <span>تسجيل كمراجعة متقنة</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "14px", fontSize: "13px", color: "var(--text-muted)", fontWeight: "700" }}>
                <span>السؤال {quizIndex + 1} من {quizQuestions.length}</span>
                <span>النتيجة: {quizScore}</span>
              </div>

              <div
                style={{
                  padding: "18px",
                  borderRadius: "16px",
                  backgroundColor: "var(--brand-xlight)",
                  border: "1px solid var(--brand-light)",
                  marginBottom: "18px",
                }}
              >
                <div style={{ fontSize: "12px", color: "var(--brand)", fontWeight: "800", marginBottom: "8px" }}>
                  اختر الآية التي تلي الآية رقم {toArabicDigits(quizQuestions[quizIndex].promptAyahNum)}:
                </div>
                <p style={{ fontSize: "21px", lineHeight: "2", fontFamily: "Thmanyah Serif Display, serif", color: "var(--text-main)" }}>
                  ﴿ {quizQuestions[quizIndex].promptText} ﴾
                </p>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {quizQuestions[quizIndex].options.map((opt) => {
                  const isCorrect = opt.ayahNum === quizQuestions[quizIndex].correctAyahNum;
                  const isSelected = selectedOption === opt.ayahNum;
                  let bg = "var(--bg-primary)";
                  let border = "1px solid var(--bg-accent)";
                  if (selectedOption !== null) {
                    if (isCorrect) {
                      bg = "var(--brand-light)";
                      border = "2px solid var(--brand)";
                    } else if (isSelected) {
                      bg = "#FEE2E2";
                      border = "2px solid var(--color-error)";
                    }
                  }
                  return (
                    <button
                      key={opt.ayahNum}
                      disabled={selectedOption !== null}
                      onClick={() => {
                        setSelectedOption(opt.ayahNum);
                        if (isCorrect) setQuizScore((s) => s + 1);
                      }}
                      style={{
                        padding: "14px 16px",
                        borderRadius: "14px",
                        border,
                        backgroundColor: bg,
                        color: "var(--text-main)",
                        textAlign: "right",
                        fontSize: "18px",
                        lineHeight: "1.9",
                        fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                        cursor: selectedOption !== null ? "default" : "pointer",
                      }}
                    >
                      {opt.text}
                    </button>
                  );
                })}
              </div>

              {selectedOption !== null && (
                <div style={{ marginTop: "16px", display: "flex", justifyContent: "flex-end" }}>
                  <button
                    onClick={() => {
                      if (quizIndex + 1 < quizQuestions.length) {
                        setQuizIndex((i) => i + 1);
                        setSelectedOption(null);
                      } else {
                        setQuizFinished(true);
                      }
                    }}
                    style={{
                      padding: "10px 22px",
                      borderRadius: "12px",
                      border: "none",
                      backgroundColor: "var(--brand)",
                      color: "#fff",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                  >
                    {quizIndex + 1 < quizQuestions.length ? "السؤال التالي" : "عرض النتيجة"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      ) : mode === "review" ? (
        /* ═══════════════════════════════════════════════════════════════════════
           MODE 4: SPACED-REPETITION REVIEW MODE
           ═══════════════════════════════════════════════════════════════════════ */
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div className="card" style={surfaceCardStyle}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "800", color: "var(--brand)" }}>
                  مراجعة سورة {surahMeta.name}
                </h3>
                <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--text-muted)" }}>
                  {memorizedAyahs.length > 0
                    ? `لديك ${memorizedAyahs.length} آية محفوظة في هذه السورة. راجعها ثم أكد إتقانك ليُحسب تقدمك تلقائياً.`
                    : `لم تحدد آيات محفوظة في سورة ${surahMeta.name} بعد؛ يمكنك مراجعة آيات النطاق المحدد (${rangeStart}–${rangeEnd}).`}
                </p>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  onClick={() => {
                    setReviewHideText((v) => !v);
                    setRevealedReviewAyahs({});
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "12px",
                    border: "1px solid var(--bg-accent)",
                    backgroundColor: "var(--bg-primary)",
                    color: "var(--text-main)",
                    fontSize: "12px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  {reviewHideText ? <Eye size={15} /> : <EyeOff size={15} />}
                  <span>{reviewHideText ? "إظهار جميع الآيات" : "إخفاء الآيات للاختبار"}</span>
                </button>
                <button
                  onClick={() => {
                    const targetNums =
                      memorizedAyahs.length > 0
                        ? memorizedAyahs
                        : ayahs
                            .filter((a) => a.numberInSurah >= rangeStart && a.numberInSurah <= rangeEnd)
                            .map((a) => a.numberInSurah);
                    onRecordReview(surahNumber, "mastered");
                    onRecordReviewedAyahs?.(surahNumber, targetNums);
                    setReviewFeedback(`تم تسجيل مراجعة ${targetNums.length} آية بنجاح وتحديث جدول التكرار المتباعد.`);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 16px",
                    borderRadius: "12px",
                    border: "none",
                    backgroundColor: "var(--brand)",
                    color: "#fff",
                    fontSize: "12px",
                    fontWeight: "800",
                    cursor: "pointer",
                  }}
                >
                  <CheckCircle2 size={15} />
                  <span>تمت المراجعة بإتقان</span>
                </button>
                <button
                  onClick={() => {
                    onRecordReview(surahNumber, "needs_practice");
                    setReviewFeedback("تمت جدولة المراجعة ليوم غد لتثبيت الآيات أكثر.");
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "9px 14px",
                    borderRadius: "12px",
                    border: "1px solid var(--gold)",
                    backgroundColor: "var(--gold-light)",
                    color: "var(--gold)",
                    fontSize: "12px",
                    fontWeight: "800",
                    cursor: "pointer",
                  }}
                >
                  <RotateCcw size={15} />
                  <span>تحتاج تثبيت</span>
                </button>
              </div>
            </div>

            {reviewFeedback && (
              <div
                style={{
                  marginTop: "12px",
                  padding: "10px 14px",
                  borderRadius: "12px",
                  backgroundColor: "var(--brand-light)",
                  color: "var(--brand)",
                  fontSize: "13px",
                  fontWeight: "700",
                }}
              >
                {reviewFeedback}
              </div>
            )}
          </div>

          <div className="card" style={{ ...surfaceCardStyle, display: "flex", flexDirection: "column", gap: "10px" }}>
            {(memorizedAyahs.length > 0
              ? ayahs.filter((a) => memorizedAyahs.includes(a.numberInSurah))
              : ayahs.filter((a) => a.numberInSurah >= rangeStart && a.numberInSurah <= rangeEnd)
            ).map((ayah) => {
              const hidden = reviewHideText && !revealedReviewAyahs[ayah.numberInSurah];
              return (
                <div
                  key={`rev_${ayah.numberInSurah}`}
                  style={{
                    padding: "14px 16px",
                    borderRadius: "14px",
                    backgroundColor: "var(--bg-primary)",
                    border: "1px solid var(--bg-accent)",
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "12px", fontWeight: "800", color: "var(--gold)" }}>
                      الآية {toArabicDigits(ayah.numberInSurah)}
                    </span>
                    <div style={{ display: "flex", gap: "8px" }}>
                      {reviewHideText && (
                        <button
                          onClick={() =>
                            setRevealedReviewAyahs((prev) => ({
                              ...prev,
                              [ayah.numberInSurah]: !prev[ayah.numberInSurah],
                            }))
                          }
                          style={{
                            padding: "5px 10px",
                            borderRadius: "8px",
                            border: "1px solid var(--bg-accent)",
                            backgroundColor: "var(--bg-card)",
                            color: "var(--text-main)",
                            fontSize: "11px",
                            fontWeight: "700",
                            cursor: "pointer",
                          }}
                        >
                          {hidden ? "إظهار الآية" : "إخفاء"}
                        </button>
                      )}
                      <button
                        onClick={() => playAyah(ayah.numberInSurah)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "5px 10px",
                          borderRadius: "8px",
                          border: "1px solid var(--brand)",
                          backgroundColor: "var(--brand-light)",
                          color: "var(--brand)",
                          fontSize: "11px",
                          fontWeight: "700",
                          cursor: "pointer",
                        }}
                      >
                        <Volume2 size={13} />
                        <span>استماع</span>
                      </button>
                    </div>
                  </div>
                  <div
                    style={{
                      fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                      fontSize: "23px",
                      lineHeight: "2.1",
                      color: hidden ? "transparent" : "var(--text-main)",
                      textShadow: hidden ? "0 0 14px rgba(17, 91, 61, 0.35)" : "none",
                      userSelect: hidden ? "none" : "text",
                      transition: "all 0.2s ease",
                    }}
                  >
                    {stripBismillahFromFirstAyah(ayah.text, surahNumber)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ═══════════════════════════════════════════════════════════════════════
           MODE 1: LISTEN & MEMORIZE
           ═══════════════════════════════════════════════════════════════════════ */
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {/* Clean Playback & Range Bar */}
          <div className="card" style={surfaceCardStyle}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <button
                  onClick={handleTogglePlayRange}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    padding: "10px 18px",
                    borderRadius: "12px",
                    border: "none",
                    backgroundColor: isPlaying ? "var(--gold)" : "var(--brand)",
                    color: "#fff",
                    fontSize: "13px",
                    fontWeight: "700",
                    cursor: "pointer",
                  }}
                >
                  {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                  <span>
                    {isPlaying
                      ? "إيقاف مؤقت"
                      : `استماع وتكرار (آية ${Math.min(rangeStart, rangeEnd)}–${Math.max(rangeStart, rangeEnd)})`}
                  </span>
                </button>

                {activeAyahNum !== null && (
                  <button
                    onClick={handleStopAudio}
                    style={secondaryPillBtnStyle}
                  >
                    <Square size={14} />
                    <span>إيقاف</span>
                  </button>
                )}

                <button
                  onClick={() => onMarkRange(surahNumber, rangeStart, rangeEnd, true)}
                  style={{
                    ...secondaryPillBtnStyle,
                    borderColor: "var(--brand)",
                    backgroundColor: "var(--brand-light)",
                    color: "var(--brand)",
                  }}
                >
                  <CheckCircle2 size={15} />
                  <span>حفظ المقطع المحدد</span>
                </button>
              </div>

              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <button
                  onClick={() => setShowTafsir((v) => !v)}
                  style={{
                    ...secondaryPillBtnStyle,
                    borderColor: showTafsir ? "var(--gold)" : "var(--bg-accent)",
                    backgroundColor: showTafsir ? "var(--gold-light)" : "var(--bg-primary)",
                    color: showTafsir ? "var(--gold)" : "var(--text-main)",
                  }}
                >
                  <Sparkles size={15} />
                  <span>{showTafsir ? "إخفاء التفسير" : "التفسير الميسر"}</span>
                </button>

                <button
                  onClick={() => setShowRepeatSettings((v) => !v)}
                  style={secondaryPillBtnStyle}
                >
                  <SlidersHorizontal size={15} />
                  <span>إعدادات التكرار والنطاق</span>
                </button>
              </div>
            </div>

            {showRepeatSettings && (
              <div
                style={{
                  marginTop: "14px",
                  paddingTop: "14px",
                  borderTop: "1px solid var(--bg-accent)",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "14px",
                  alignItems: "center",
                }}
              >
                <label style={labelInlineStyle}>
                  من آية:
                  <input
                    type="number"
                    min={1}
                    max={surahMeta.ayahCount}
                    value={rangeStartStr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRangeStartStr(val);
                      const num = Number(val);
                      if (val !== "" && !Number.isNaN(num) && num >= 1) {
                        setRangeStart(Math.min(surahMeta.ayahCount, num));
                      }
                    }}
                    onBlur={() => {
                      const num = Math.max(1, Math.min(surahMeta.ayahCount, Number(rangeStartStr) || 1));
                      setRangeStart(num);
                      setRangeStartStr(String(num));
                    }}
                    style={numInputStyle}
                  />
                </label>
                <label style={labelInlineStyle}>
                  إلى آية:
                  <input
                    type="number"
                    min={1}
                    max={surahMeta.ayahCount}
                    value={rangeEndStr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRangeEndStr(val);
                      const num = Number(val);
                      if (val !== "" && !Number.isNaN(num) && num >= 1) {
                        setRangeEnd(Math.min(surahMeta.ayahCount, num));
                      }
                    }}
                    onBlur={() => {
                      const num = Math.max(1, Math.min(surahMeta.ayahCount, Number(rangeEndStr) || 1));
                      setRangeEnd(num);
                      setRangeEndStr(String(num));
                    }}
                    style={numInputStyle}
                  />
                </label>
                <label style={labelInlineStyle}>
                  تكرار كل آية:
                  <select value={repeatPerAyah} onChange={(e) => setRepeatPerAyah(Number(e.target.value))} style={selectMiniStyle}>
                    {[1, 2, 3, 5, 7, 10].map((n) => (
                      <option key={n} value={n}>{n} مرات</option>
                    ))}
                  </select>
                </label>
                <label style={labelInlineStyle}>
                  تكرار المقطع:
                  <select value={repeatRange} onChange={(e) => setRepeatRange(Number(e.target.value))} style={selectMiniStyle}>
                    <option value={1}>مرة واحدة</option>
                    <option value={2}>مرتان</option>
                    <option value={3}>3 مرات</option>
                    <option value={5}>5 مرات</option>
                    <option value={0}>تكرار مستمر</option>
                  </select>
                </label>
                <label style={labelInlineStyle}>
                  السرعة:
                  <select value={playbackRate} onChange={(e) => setPlaybackRate(Number(e.target.value))} style={selectMiniStyle}>
                    <option value={0.75}>بطيء (0.75x)</option>
                    <option value={1}>طبيعي (1x)</option>
                    <option value={1.25}>سريع (1.25x)</option>
                  </select>
                </label>
              </div>
            )}

            {isPlaying && activeAyahNum !== null && (
              <div style={{ marginTop: "10px", fontSize: "12px", color: "var(--brand)", fontWeight: "700", display: "flex", alignItems: "center", gap: "6px" }}>
                <Volume2 size={15} />
                <span>
                  يتم الآن تلاوة الآية {activeAyahNum} — التكرار {ayahRepeatDone + 1} من {repeatPerAyah}
                </span>
              </div>
            )}
          </div>

          {/* Continuous Inline Mushaf Sheet */}
          <div
            className="card"
            style={{
              padding: "24px 22px",
              borderRadius: "22px",
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--bg-accent)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            {surahNumber !== 1 && surahNumber !== 9 && (
              <div
                style={{
                  textAlign: "center",
                  fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                  fontSize: "23px",
                  color: "var(--brand)",
                  fontWeight: "bold",
                  marginBottom: "18px",
                  paddingBottom: "12px",
                  borderBottom: "1px solid var(--bg-accent)",
                }}
              >
                بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
              </div>
            )}

            {/* Compact Quick Bar for Currently Active or Selected Ayah */}
            {(() => {
              const targetNum = activeAyahNum ?? selectedAyahForActions;
              const isTargetMemorized = memorizedSet.has(targetNum);
              const isTargetPlaying = activeAyahNum === targetNum && isPlaying;
              return (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    padding: "10px 14px",
                    borderRadius: "14px",
                    backgroundColor: "var(--bg-primary)",
                    border: "1px solid var(--bg-accent)",
                    marginBottom: "18px",
                  }}
                >
                  <span style={{ fontSize: "13px", fontWeight: "800", color: "var(--brand)" }}>
                    الآية {toArabicDigits(targetNum)} (اضغط على أي آية للتشغيل، أو رقم الآية لتحديد الحفظ)
                  </span>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isTargetPlaying) handleStopAudio();
                        else {
                          setAyahRepeatDone(0);
                          playAyah(targetNum);
                        }
                      }}
                      style={secondaryPillBtnStyle}
                    >
                      {isTargetPlaying ? <Square size={13} /> : <Volume2 size={13} color="var(--brand)" />}
                      <span>{isTargetPlaying ? "إيقاف" : "استماع"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRangeStart(targetNum);
                        setRangeEnd(surahMeta.ayahCount);
                        setRangeStartStr(String(targetNum));
                        setRangeEndStr(String(surahMeta.ayahCount));
                        setReciteScope("range");
                        resetReciteSession();
                        setMode("recite");
                      }}
                      style={secondaryPillBtnStyle}
                    >
                      <Mic size={13} color="var(--gold)" />
                      <span>سمّع من هنا</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleAyah(surahNumber, targetNum)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "6px 12px",
                        borderRadius: "10px",
                        border: isTargetMemorized ? "none" : "1px solid var(--bg-accent)",
                        backgroundColor: isTargetMemorized ? "var(--brand)" : "var(--bg-card)",
                        color: isTargetMemorized ? "#fff" : "var(--text-muted)",
                        fontSize: "12px",
                        fontWeight: "700",
                        cursor: "pointer",
                      }}
                    >
                      <Check size={13} />
                      <span>{isTargetMemorized ? "محفوظة" : "تحديد كمحفوظة"}</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Inline Side-by-Side Verses */}
            <div
              style={{
                fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                fontSize: "26px",
                lineHeight: "2.55",
                color: "var(--text-main)",
                textAlign: "justify",
                direction: "rtl",
              }}
            >
              {ayahs.map((ayah) => {
                const isMemorized = memorizedSet.has(ayah.numberInSurah);
                const isActive = activeAyahNum === ayah.numberInSurah;
                const inSelectedRange =
                  ayah.numberInSurah >= Math.min(rangeStart, rangeEnd) &&
                  ayah.numberInSurah <= Math.max(rangeStart, rangeEnd);

                return (
                  <span
                    key={ayah.numberInSurah}
                    ref={(el) => {
                      ayahRefs.current[ayah.numberInSurah] = el;
                    }}
                    onClick={() => {
                      setSelectedAyahForActions(ayah.numberInSurah);
                      if (isActive && isPlaying) {
                        handleStopAudio();
                      } else {
                        setAyahRepeatDone(0);
                        playAyah(ayah.numberInSurah);
                      }
                    }}
                    style={{
                      backgroundColor: isActive
                        ? "rgba(34, 197, 94, 0.24)"
                        : isMemorized
                        ? "var(--brand-xlight)"
                        : "transparent",
                      color: isActive ? "var(--brand)" : "var(--text-main)",
                      borderBottom: isActive
                        ? "2px solid var(--brand)"
                        : inSelectedRange
                        ? "1px dashed var(--gold-mid)"
                        : "none",
                      borderRadius: "8px",
                      padding: "2px 4px",
                      cursor: "pointer",
                      transition: "background-color 0.2s ease",
                    }}
                    title="اضغط للاستماع للآية"
                  >
                    {ayah.text}{" "}
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedAyahForActions(ayah.numberInSurah);
                        onToggleAyah(surahNumber, ayah.numberInSurah);
                      }}
                      style={{
                        color: isMemorized ? "#16A34A" : "var(--gold)",
                        fontSize: "19px",
                        fontWeight: isMemorized ? "800" : "normal",
                        cursor: "pointer",
                      }}
                      title={isMemorized ? "محفوظة — اضغط للإلغاء" : "اضغط لتحديد الآية كمحفوظة"}
                    >
                      ﴿{toArabicDigits(ayah.numberInSurah)}﴾
                    </span>{" "}
                  </span>
                );
              })}
            </div>

            {showTafsir && (
              <div
                style={{
                  marginTop: "20px",
                  paddingTop: "16px",
                  borderTop: "1px solid var(--bg-accent)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <h4 style={{ margin: 0, color: "var(--gold)", fontSize: "15px", fontWeight: "800" }}>
                  التفسير الميسر لآيات السورة:
                </h4>
                {ayahs.map((ayah) => (
                  <div
                    key={`taf_${ayah.numberInSurah}`}
                    style={{
                      padding: "10px 14px",
                      borderRadius: "12px",
                      backgroundColor: activeAyahNum === ayah.numberInSurah ? "var(--brand-light)" : "var(--bg-primary)",
                      fontSize: "13px",
                      lineHeight: "1.8",
                    }}
                  >
                    <strong style={{ color: "var(--brand)" }}>آية {ayah.numberInSurah}: </strong>
                    <span>{ayah.tafsir}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const surfaceCardStyle: React.CSSProperties = {
  padding: "20px",
  borderRadius: "20px",
  backgroundColor: "var(--bg-card)",
  border: "1px solid var(--bg-accent)",
  boxShadow: "var(--shadow-card)",
};

const badgeStyle: React.CSSProperties = {
  fontSize: "12px",
  fontWeight: "700",
  padding: "4px 10px",
  borderRadius: "10px",
  backgroundColor: "var(--bg-accent)",
  color: "var(--text-main)",
};

const selectControlStyle: React.CSSProperties = {
  padding: "8px 12px",
  borderRadius: "12px",
  border: "1px solid var(--bg-accent)",
  backgroundColor: "var(--bg-primary)",
  color: "var(--text-main)",
  fontSize: "13px",
  fontWeight: "700",
  cursor: "pointer",
};

const secondaryPillBtnStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  padding: "7px 12px",
  borderRadius: "10px",
  borderWidth: "1px",
  borderStyle: "solid",
  borderColor: "var(--bg-accent)",
  backgroundColor: "var(--bg-primary)",
  color: "var(--text-main)",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer",
};

const labelInlineStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "12px",
  fontWeight: "700",
  color: "var(--text-muted)",
};

const numInputStyle: React.CSSProperties = {
  width: "62px",
  padding: "6px 8px",
  borderRadius: "10px",
  border: "1px solid var(--bg-accent)",
  backgroundColor: "var(--bg-primary)",
  color: "var(--text-main)",
  fontSize: "13px",
  fontWeight: "700",
  textAlign: "center",
};

const selectMiniStyle: React.CSSProperties = {
  padding: "6px 10px",
  borderRadius: "10px",
  border: "1px solid var(--bg-accent)",
  backgroundColor: "var(--bg-primary)",
  color: "var(--text-main)",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer",
};
