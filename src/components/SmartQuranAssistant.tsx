import React, { useState, useRef, useEffect } from "react";
import {
  Bot,
  X,
  Send,
  Sparkles,
  BookOpen,
  Calendar,
  Search,
  GitCompare,
  ArrowLeft,
  ShieldCheck,
} from "lucide-react";
import { SURAHS, getSurahByNumber, TOTAL_QURAN_AYAHS, TOTAL_QURAN_SURAHS } from "../data/surahs";
import { matchKnowledgeBase, findJuzInfo } from "../data/quranKnowledge";
import { normalizeQuranicArabic } from "../utils/quranSpeech";
import type { MemorizedMap } from "../hooks/useQuranMemorization";

interface ChatMessage {
  id: string;
  sender: "user" | "bot";
  text: string;
  verified?: boolean;
  actionSurah?: number;
  actionLabel?: string;
  applyTarget?: number;
}

interface SmartQuranAssistantProps {
  activeSurah: number;
  memorizedAyahs: MemorizedMap;
  totalMemorizedAyahs: number;
  totalRecitedAyahs?: number;
  totalReviewedAyahs?: number;
  overallProgressPercent?: number;
  dueReviewsCount: number;
  onOpenSurah: (surahNumber: number, mode?: "memorize" | "recite" | "test" | "review") => void;
  onSetDailyTarget: (target: number) => void;
}

const COLLOQUIAL_STOPWORDS = [
  "ازاي", "إزاي", "ليه", "عشان", "ممكن", "عاوز", "عايز", "محتاج", "مفيش", "فين",
  "امتى", "إمتى", "ايه", "إيه", "اي", "مش", "كده", "النهارده", "بكره", "امبارح",
  "تعمل", "تقدر", "شغال", "بايظ", "حلو", "وحش", "الطقس", "الساعة", "التاريخ",
  "مين", "فين", "كام", "بكام", "دولار", "كورة", "ماتش", "فيلم", "اغنية",
];

export const SmartQuranAssistant: React.FC<SmartQuranAssistantProps> = ({
  activeSurah,
  memorizedAyahs,
  totalMemorizedAyahs,
  totalRecitedAyahs = 0,
  totalReviewedAyahs = 0,
  overallProgressPercent = 0,
  dueReviewsCount,
  onOpenSurah,
  onSetDailyTarget,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);

  // Draggable floating button position (stored in localStorage)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const safeMaxY = typeof window !== "undefined" ? Math.max(80, window.innerHeight - 126) : 500;
    const safeMaxX = typeof window !== "undefined" ? Math.max(10, window.innerWidth - 70) : 300;
    try {
      const saved = localStorage.getItem("tawazon_bot_pos_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === "number" && typeof parsed?.y === "number") {
          return {
            x: Math.max(8, Math.min(safeMaxX, parsed.x)),
            y: Math.max(80, Math.min(safeMaxY, parsed.y)),
          };
        }
      }
    } catch {}
    if (typeof window !== "undefined") {
      return {
        x: 12,
        y: safeMaxY,
      };
    }
    return { x: 12, y: 500 };
  });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      sender: "bot",
      verified: true,
      text: "أهلاً بك في مساعد توازن الذكي. أعتمد حصرياً على النص القرآني الموثق، التفسير الميسر، وبيانات السور المؤكدة دون أي تأليف.\n\nاسألني بالتفصيل عن أي شيء: «تفسير سورة الرعد 1»، «متشابهات السورة»، «احسب تقدمي»، «أطول سورة»، «بنسى كتير»، أو «خطة 10 أيام».",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const surahMeta = getSurahByNumber(activeSurah);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  const pushMessage = (msg: Omit<ChatMessage, "id">) => {
    setMessages((prev) => [...prev, { ...msg, id: `${Date.now()}_${Math.random()}` }]);
  };

  const detectMentionedSurahs = (text: string) => {
    const norm = normalizeQuranicArabic(text);
    return SURAHS.filter((s) => norm.includes(normalizeQuranicArabic(s.name)));
  };

  // 1. Exact Verified Surah Info / Comparison
  const handleVerifiedSurahFacts = (surahNums: number[]) => {
    const lines = surahNums.slice(0, 3).map((num) => {
      const s = getSurahByNumber(num);
      const memCount = (memorizedAyahs[s.number] || []).length;
      const pct = Math.round((memCount / s.ayahCount) * 100);
      return `• سورة ${s.name} (رقم ${s.number}): ${s.revelationType}، عدد آياتها ${s.ayahCount} آية، تبدأ في الجزء ${s.juz} (صفحة ${s.pageStart} في مصحف المدينة). نسبة حفظك فيها: ${memCount}/${s.ayahCount} (${pct}%).`;
    });

    pushMessage({
      sender: "bot",
      verified: true,
      text: lines.join("\n\n"),
      actionSurah: surahNums[0],
      actionLabel: `افتح سورة ${getSurahByNumber(surahNums[0]).name}`,
    });
  };

  // 2. Find Mutashabihat in current or mentioned surah
  const handleSimilarities = async (targetSurah = activeSurah) => {
    const meta = getSurahByNumber(targetSurah);
    setIsTyping(true);
    try {
      const res = await fetch(`https://api.alquran.cloud/v1/surah/${targetSurah}/quran-simple-clean`);
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      const ayahs: { numberInSurah: number; text: string }[] = json?.data?.ayahs || [];

      const prefixGroups = new Map<string, { num: number; text: string }[]>();
      for (const a of ayahs) {
        const words = normalizeQuranicArabic(a.text).split(" ").filter(Boolean);
        if (words.length >= 2) {
          const key = `${words[0]} ${words[1]}`;
          const list = prefixGroups.get(key) || [];
          list.push({ num: a.numberInSurah, text: a.text });
          prefixGroups.set(key, list);
        }
      }

      const repeated = Array.from(prefixGroups.entries())
        .filter(([, items]) => items.length > 1)
        .slice(0, 4);

      if (repeated.length === 0) {
        pushMessage({
          sender: "bot",
          verified: true,
          text: `تم فحص جميع آيات سورة ${meta.name} (${meta.ayahCount} آية) من النص القرآني الموثق:\n\nلا توجد آيات متشابهة في البداية داخل هذه السورة، مما يجعل حفظها أكثر سلاسة ووضوحاً. يمكنك التركيز على الربط الموضوعي بين الآيات أو مراجعتها مباشرة من تبويب «مراجعة».`,
          actionSurah: targetSurah,
          actionLabel: `مراجعة سورة ${meta.name}`,
        });
      } else {
        const sections = repeated
          .map(([phrase, items]) => {
            const examples = items
              .slice(0, 3)
              .map((it) => `   - الآية (${it.num}): «${it.text}»`)
              .join("\n");
            return `• التشابه في بداية الآيات بعبارة «${phrase}...» (تكررت ${items.length} مرات في الآيات: ${items.map((i) => i.num).join("، ")}):\n${examples}`;
          })
          .join("\n\n");

        pushMessage({
          sender: "bot",
          verified: true,
          text: `شرح تفصيلي لمتشابهات سورة ${meta.name} (${meta.ayahCount} آية) من النص القرآني الموثق:\n\n${sections}\n\nنصيحة عملية للتفريق: احفظ الكلمة التي تلي البداية المتشابهة مباشرة في كل آية، واربط رقم الآية بسياقها قبل الانتقال للآية التالية.`,
          actionSurah: targetSurah,
          actionLabel: `تسميع سورة ${meta.name}`,
        });
      }
    } catch {
      pushMessage({
        sender: "bot",
        text: "تعذر التحقق من نص السورة حالياً بسبب الاتصال بالإنترنت، ولن أذكر معلومة غير متحققة.",
      });
    } finally {
      setIsTyping(false);
    }
  };

  // 3. Verified Ayah + Tafsir lookup
  const handleTafsirLookup = async (surahNum: number, ayahNum: number) => {
    const meta = getSurahByNumber(surahNum);
    if (ayahNum < 1 || ayahNum > meta.ayahCount) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `تنبيه: سورة ${meta.name} عدد آياتها ${meta.ayahCount} آية فقط، لذا لا توجد الآية رقم ${ayahNum}.`,
      });
      return;
    }

    setIsTyping(true);
    try {
      const res = await fetch(
        `https://api.alquran.cloud/v1/ayah/${surahNum}:${ayahNum}/editions/quran-uthmani,ar.muyassar`
      );
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      const editions = json?.data;
      if (Array.isArray(editions) && editions.length >= 2 && editions[0]?.text) {
        pushMessage({
          sender: "bot",
          verified: true,
          text: `سورة ${meta.name} — الآية ${ayahNum} من ${meta.ayahCount}:\n﴿ ${editions[0].text} ﴾\n\nالتفسير الميسر:\n${editions[1].text}`,
          actionSurah: surahNum,
          actionLabel: `تسميع سورة ${meta.name}`,
        });
      } else {
        throw new Error("not found");
      }
    } catch {
      pushMessage({
        sender: "bot",
        text: `تعذر جلب النص الموثق للآية ${ayahNum} من سورة ${meta.name} حالياً.`,
      });
    } finally {
      setIsTyping(false);
    }
  };

  // 3b. Verified Surah Tafsir (Al-Muyassar) — full for short surahs, first 7 ayahs for longer ones
  const handleSurahTafsir = async (surahNum: number) => {
    const meta = getSurahByNumber(surahNum);
    setIsTyping(true);
    try {
      const res = await fetch(
        `https://api.alquran.cloud/v1/surah/${surahNum}/editions/quran-uthmani,ar.muyassar`
      );
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      const editions = json?.data;
      const uAyahs: any[] = editions?.[0]?.ayahs || [];
      const tAyahs: any[] = editions?.[1]?.ayahs || [];
      if (uAyahs.length === 0 || tAyahs.length === 0) throw new Error("empty");

      const limit = Math.min(7, uAyahs.length);
      const lines = uAyahs
        .slice(0, limit)
        .map((a, i) => `﴿${a.text}﴾ (${a.numberInSurah})\nالتفسير: ${tAyahs[i]?.text || ""}`)
        .join("\n\n");

      const moreNote =
        meta.ayahCount > limit
          ? `\n\nللاطلاع على تفسير أي آية أخرى في السورة، اكتب مثلاً: «تفسير ${meta.name} ${limit + 1}».`
          : "";

      pushMessage({
        sender: "bot",
        verified: true,
        text: `تفسير سورة ${meta.name} (التفسير الميسر الموثق):\n\n${lines}${moreNote}`,
        actionSurah: surahNum,
        actionLabel: `تسميع سورة ${meta.name}`,
      });
    } catch {
      pushMessage({
        sender: "bot",
        text: `تعذر جلب التفسير الموثق لسورة ${meta.name} حالياً.`,
      });
    } finally {
      setIsTyping(false);
    }
  };

  // 3c. Phrase-based or Surah-based Tafsir lookup
  const handlePhraseOrSurahTafsir = async (rawText: string, mentionedSurahNum?: number) => {
    const asksWholeSurah = /(?:سورة|سوره)/.test(rawText);
    const cleanedPhrase = rawText
      .replace(/[؟?!.,،:؛"'«»()[\]]/g, " ")
      .replace(/(?:^|\s)(?:تفسير|معنى|معني|شرح|آية|ايه|سورة|سوره|قوله|تعالى|تعالي)(?=\s|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!asksWholeSurah && cleanedPhrase.length >= 4) {
      setIsTyping(true);
      try {
        const res = await fetch(
          `https://api.alquran.cloud/v1/search/${encodeURIComponent(cleanedPhrase)}/all/quran-simple-clean`
        );
        if (res.ok) {
          const json = await res.json();
          const matches: any[] = json?.data?.matches || [];
          if (matches.length > 0) {
            const preferred =
              (mentionedSurahNum
                ? matches.find((m) => m.surah?.number === mentionedSurahNum)
                : null) || matches[0];
            if (preferred?.surah?.number && preferred?.numberInSurah) {
              setIsTyping(false);
              await handleTafsirLookup(preferred.surah.number, preferred.numberInSurah);
              return;
            }
          }
        }
      } catch {
        // Fall through to surah tafsir fallback
      } finally {
        setIsTyping(false);
      }
    }

    await handleSurahTafsir(mentionedSurahNum || activeSurah);
  };

  // 4. Verified Quran-wide keyword search
  const handleQuranSearch = async (query: string) => {
    setIsTyping(true);
    try {
      const res = await fetch(
        `https://api.alquran.cloud/v1/search/${encodeURIComponent(query)}/all/quran-simple-clean`
      );
      if (res.status === 404) {
        pushMessage({
          sender: "bot",
          verified: true,
          text: `لم أجد آية مطابقة لعبارة «${query}» في النص القرآني. تأكد من كتابة كلمة قرآنية بدون تشكيل، أو اكتب اسم السورة ورقم الآية (مثل: البقرة 255).`,
        });
        return;
      }
      if (!res.ok) throw new Error("fetch failed");
      const json = await res.json();
      const matches: any[] = json?.data?.matches || [];
      if (matches.length === 0) {
        pushMessage({
          sender: "bot",
          verified: true,
          text: `لم أجد آية مطابقة لعبارة «${query}» في النص القرآني.`,
        });
      } else {
        const top = matches.slice(0, 4);
        const formatted = top
          .map((m) => `• ${m.surah?.name} (آية ${m.numberInSurah}): ${m.text}`)
          .join("\n\n");
        const firstSurah = top[0]?.surah?.number;
        pushMessage({
          sender: "bot",
          verified: true,
          text: `تم العثور على ${matches.length} نتيجة مطابقة لـ «${query}»:\n\n${formatted}`,
          actionSurah: firstSurah,
          actionLabel: firstSurah ? `افتح ${top[0]?.surah?.name}` : undefined,
        });
      }
    } catch {
      pushMessage({
        sender: "bot",
        text: "تعذر البحث في قاعدة بيانات القرآن حالياً. يرجى التحقق من الاتصال.",
      });
    } finally {
      setIsTyping(false);
    }
  };

  // 5. Smart Logical Plan Advisor
  const handlePlanSuggestion = (targetSurah = activeSurah, daysCount?: number) => {
    const meta = getSurahByNumber(targetSurah);
    const memCount = (memorizedAyahs[targetSurah] || []).length;
    const remainingInSurah = Math.max(0, meta.ayahCount - memCount);
    const days = daysCount && daysCount > 0 ? daysCount : 7;

    if (remainingInSurah === 0) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `تحليل التقدم: أتممت حفظ سورة ${meta.name} بالكامل (${meta.ayahCount} آية). يُنصح بمراجعتها الآن في وضع التسميع الصوتي المباشر لتثبيتها.`,
        actionSurah: targetSurah,
        actionLabel: "ابدأ التسميع الآن",
      });
      return;
    }

    const suggestedDaily = Math.max(1, Math.ceil(remainingInSurah / days));
    pushMessage({
      sender: "bot",
      verified: true,
      text: `خطة منطقية محسوبة لسورة ${meta.name}:\n• إجمالي آيات السورة: ${meta.ayahCount} آية\n• المحفوظ منها: ${memCount} آية، والمتبقي: ${remainingInSurah} آية\n• لإتمام المتبقي خلال ${days} أيام: تحتاج إلى ${suggestedDaily} آيات يومياً (مع مراجعة ما تم حفظه في اليوم السابق).\n• إجمالي تقدمك في القرآن: ${totalMemorizedAyahs} من ${TOTAL_QURAN_AYAHS} آية، ولديك ${dueReviewsCount} مراجعات مستحقة اليوم.`,
      applyTarget: suggestedDaily,
    });
  };

  const tryOptionalFreeGemini = async (userPrompt: string): Promise<string | null> => {
    const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY;
    if (!apiKey) return null;
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `أنت مساعد تحفيظ قرآن دقيق جداً. القاعدة الصارمة: لا تؤلف أي آية أو حديث أو معلومة من عندك. تحقق من كل رقم آية واسم سورة، وإذا لم تكن متأكداً بنسبة 100% قل بوضوح "لا أملك معلومة مؤكدة عن ذلك". السورة الحالية: ${surahMeta.name} (${surahMeta.ayahCount} آية). سؤال المستخدم: ${userPrompt}`,
                  },
                ],
              },
            ],
          }),
        }
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
    } catch {
      return null;
    }
  };

  const processUserQuery = async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;

    pushMessage({ sender: "user", text });
    const norm = normalizeQuranicArabic(text);

    // ── 1. Greetings, Thanks, Compliments & Prayers ──
    const isGreeting =
      /^(اهلا|مرحبا|السلام عليكم|وعليكم السلام|هلا|هاي|ازيك|ازيكم|كيف حالك|كيفك|عامل ايه|عامل اي|اخبارك|صباح الخير|صباح الفل|مساء الخير|مساء الفل|تصبح على خير|سلام|باي|مع السلامه|شكرا|جزاك الله خيرا|بارك الله فيك|تسلم|تمام|الحمد لله|كويس|شاطر|برافو|ممتاز|الله ينور|ادعيلي)$/.test(
        norm
      ) ||
      norm.includes("ازيك") ||
      norm.includes("عامل اي") ||
      norm.includes("كيف حالك") ||
      norm.includes("اخبارك") ||
      norm.includes("شكرا") ||
      norm.includes("جزاك الله") ||
      norm.includes("بارك الله") ||
      norm.includes("الله ينور") ||
      norm.includes("ادعيلي");

    if (isGreeting) {
      const isDuaRequest = norm.includes("ادعيلي");
      pushMessage({
        sender: "bot",
        verified: true,
        text: isDuaRequest
          ? "اللهم ارزقك حفظ كتابك الكريم، وثبّته في صدرك، واجعله نوراً لك في الدنيا والآخرة، وبارك لك في وقتك وذكائك."
          : `أهلاً بك يا بطل! الحمد لله بخير. السورة المفتوحة الآن هي سورة ${surahMeta.name} (${surahMeta.ayahCount} آية).\nقولي تحب نعمل إيه دلوقتي؟ (تفسير آية، متشابهات السورة، خطة حفظ، أو سؤال في التجويد).`,
      });
      return;
    }

    // ── 1b. "I want to ask you..." prefaces ("عاوز اسالك", "ممكن اسالك", "عندي سؤال") ──
    const isAskPreface =
      norm.includes("اسالك") ||
      norm.includes("عندي سؤال") ||
      norm.includes("بسالك") ||
      norm.includes("ممكن سؤال");

    if (isAskPreface) {
      const isAboutTajweed = norm.includes("تجويد") || norm.includes("تجويدي");
      pushMessage({
        sender: "bot",
        verified: true,
        text: isAboutTajweed
          ? "تفضل، اسألني عن أي حكم تجويدي تريده! أستطيع شرح: أحكام النون الساكنة والتنوين، الميم الساكنة، المدود، القلقلة، الغنة، التفخيم والترقيق، وعلامات الوقف في المصحف."
          : "تفضل، اسأل ما شئت! أنا جاهز للإجابة بمعلومات موثقة عن: أي آية أو سورة، التفسير الميسر، أحكام التجويد، المتشابهات، أو خطط الحفظ.",
      });
      return;
    }

    // ── 1c. Automatic Progress & Memorization Report ──
    const isProgressQuery =
      norm.includes("تقدمي") ||
      norm.includes("حفظت قد") ||
      norm.includes("سمعت قد") ||
      norm.includes("احسب") ||
      norm.includes("مستواي") ||
      norm.includes("انجازي");

    if (isProgressQuery) {
      const surahMemCount = (memorizedAyahs[activeSurah] || []).length;
      pushMessage({
        sender: "bot",
        verified: true,
        text:
          `تقرير تقدمك المحسوب تلقائياً من نشاطك الفعلي:\n\n` +
          `• إجمالي الآيات المحفوظة: ${totalMemorizedAyahs} آية من أصل ${TOTAL_QURAN_AYAHS} آية.\n` +
          `• الآيات التي سمّعتها بالصوت: ${totalRecitedAyahs} آية.\n` +
          `• الآيات التي راجعتها وثبّتّها: ${totalReviewedAyahs} آية.\n` +
          `• نسبة التقدم الإجمالية المحسوبة: ${overallProgressPercent}%.\n` +
          `• السورة المفتوحة حالياً (${surahMeta.name}): حفظت منها ${surahMemCount} من ${surahMeta.ayahCount} آية.\n` +
          `• السور المستحقة للمراجعة اليوم: ${dueReviewsCount} سورة.\n\n` +
          `التوصية العملية: استمر في التسميع الصوتي المباشر ليُحسب حفظك تلقائياً، ثم انتقل إلى تبويب «مراجعة» لتثبيت الآيات.`,
        actionSurah: activeSurah,
        actionLabel: `مراجعة سورة ${surahMeta.name}`,
      });
      return;
    }

    // ── 2. Capabilities & Help ──
    if (
      /^(مساعده|مساعدة|هيلب)$/.test(norm) ||
      norm.includes("تقدر تعمل") ||
      norm.includes("بتعمل اي") ||
      norm.includes("تعمل ايه") ||
      norm.includes("تستطيع") ||
      norm.includes("وظيفتك") ||
      norm.includes("مين انت") ||
      norm.includes("انت مين")
    ) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `أستطيع مساعدتك بمعلومات موثقة 100% في كل ما يلي:\n\n1. البحث عن آية أو كلمة قرآنية (اكتب: «ابحث عن الصبر»).\n2. عرض أي آية وتفسيرها الميسر (اكتب: «البقرة 255» أو «آية الكرسي»).\n3. كشف متشابهات السورة (اكتب: «متشابهات ${surahMeta.name}»).\n4. إحصائيات وبيانات الـ 114 سورة (اكتب: «أطول سورة»، «السور المكية»، «معلومات سورة الملك»).\n5. تصميم خطة حفظ مخصصة وحساب المدة (اكتب: «خطة 10 أيام»).\n6. نصائح عملية لتثبيت الحفظ وحل مشاكل الموقع (مثل: «بنسى كتير» أو «المايك مش شغال»).`,
      });
      return;
    }

    // ── 3. Motivation & Memorization Struggles (Forgetting / Laziness / Difficulty) ──
    if (
      norm.includes("بنسى") ||
      norm.includes("نسيت") ||
      norm.includes("مش قادر") ||
      norm.includes("مكسل") ||
      norm.includes("كسل") ||
      norm.includes("صعب") ||
      norm.includes("زهقان") ||
      norm.includes("تثبيت") ||
      norm.includes("اثبت الحفظ")
    ) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `نصيحة مجربة لتثبيت الحفظ ومنع النسيان:\n1. قلّل الورد اليومي قليلاً (مثلاً 3 إلى 5 آيات فقط) ولا تنتقل للجديد قبل إتقان القديم.\n2. استمع لكل آية 5 مرات بصوت قارئ متقن (مثل الحصري أو أيمن سويد) قبل ترديدها.\n3. اقرأ التفسير الميسر للآية لأن فهم المعنى يربط الآيات ببعضها.\n4. راجع ما حفظته في وضع «التسميع الصوتي المباشر» وصلِّ بما حفظته في قيامك أو نوافل يومك.`,
        actionSurah: activeSurah,
        actionLabel: `تسميع سورة ${surahMeta.name} الآن`,
      });
      return;
    }

    // ── 4. Site Troubleshooting & Navigation Questions ──
    if (norm.includes("مايك") || norm.includes("ميكروفون") || norm.includes("صوت") && norm.includes("مش شغال")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `بخصوص المايكروفون في التسميع المباشر:\n• يعمل التسميع المباشر الآن على جميع المتصفحات (Chrome، Edge، Safari، وBrave) عبر بث Gemini Live الصوتي.\n• تأكد من السماح بصلاحية المايكروفون من أيقونة القفل/الإعدادات في شريط العنوان أعلى المتصفح.`,
      });
      return;
    }

    if (norm.includes("مجاني") || norm.includes("بكام") || norm.includes("فلوس") || norm.includes("اشتراك")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `منصة توازن مجانية بالكامل 100% لجميع المستخدمين — الحفظ، التسميع، المصحف، المراجعة، وهذا المساعد الذكي بدون أي اشتراكات.`,
      });
      return;
    }

    if (norm.includes("مصحف") && (norm.includes("فين") || norm.includes("اقرا") || norm.includes("قراءه"))) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `يمكنك قراءة المصحف كاملاً من صفحات مصحف المدينة المنورة (604 صفحة) مع حفظ علامة التوقف والانتقال المباشر لأي سورة أو صفحة بالضغط على تبويب «المصحف» في القائمة.`,
      });
      return;
    }

    // ── 5. Verified Global Quran Facts & Statistics ──
    if (norm.includes("عدد سور") || norm.includes("كام سوره") || norm.includes("كم سوره")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `عدد سور القرآن الكريم هو ${TOTAL_QURAN_SURAHS} سورة، تبدأ بسورة الفاتحة وتنتهي بسورة الناس.`,
      });
      return;
    }

    if (norm.includes("عدد ايات القران") || norm.includes("كام ايه في القران") || norm.includes("كم ايه في القران")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `عدد آيات القرآن الكريم (بالعد الكوفي المعتمد في مصحف المدينة) هو ${TOTAL_QURAN_AYAHS} آية.`,
      });
      return;
    }

    if (norm.includes("عدد اجزاء") || norm.includes("كام جزء") || norm.includes("كم جزء") || norm.includes("كام صفحه") || norm.includes("عدد صفحات")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `ينقسم القرآن الكريم إلى 30 جزءاً، ويقع في 604 صفحات حسب طبعة مصحف المدينة المنورة القياسية.`,
      });
      return;
    }

    if (norm.includes("اطول سوره")) {
      const longest = [...SURAHS].sort((a, b) => b.ayahCount - a.ayahCount)[0];
      pushMessage({
        sender: "bot",
        verified: true,
        text: `أطول سورة في القرآن الكريم هي سورة ${longest.name}، وعدد آياتها ${longest.ayahCount} آية (${longest.revelationType}).`,
        actionSurah: longest.number,
        actionLabel: `افتح سورة ${longest.name}`,
      });
      return;
    }

    if (norm.includes("اقصر سوره")) {
      const shortest = SURAHS.filter((s) => s.ayahCount === 3).map((s) => s.name).join("، ");
      pushMessage({
        sender: "bot",
        verified: true,
        text: `أقصر سور القرآن الكريم من حيث عدد الآيات (3 آيات) هي: ${shortest}، وأقلها كلمات هي سورة الكوثر.`,
        actionSurah: 108,
        actionLabel: "افتح سورة الكوثر",
      });
      return;
    }

    if (norm.includes("مكيه") && norm.includes("مدنيه") || norm.includes("السور المكيه") || norm.includes("السور المدنيه")) {
      const makki = SURAHS.filter((s) => s.revelationType === "مكية").length;
      const madani = SURAHS.filter((s) => s.revelationType === "مدنية").length;
      pushMessage({
        sender: "bot",
        verified: true,
        text: `بحسب تصنيف المصحف المعتمد في الموقع:\n• عدد السور المكية: ${makki} سورة.\n• عدد السور المدنية: ${madani} سورة.\n• المجموع: ${makki + madani} سورة.`,
      });
      return;
    }

    if (norm.includes("بدون بسمله") || norm.includes("لا تبدا بالبسمله") || norm.includes("من غير بسم الله")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `السورة التي لا تبدأ بالبسملة في المصحف هي سورة التوبة (السورة رقم 9، وعدد آياتها 129 آية).`,
        actionSurah: 9,
        actionLabel: "افتح سورة التوبة",
      });
      return;
    }

    if (norm.includes("المعوذتين") || norm.includes("المعوذتان")) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `المعوذتان هما السورتان الأخيرتان في القرآن الكريم: سورة الفلق (رقم 113 - 5 آيات) وسورة الناس (رقم 114 - 6 آيات).`,
        actionSurah: 113,
        actionLabel: "افتح سورة الفلق",
      });
      return;
    }

    // ── 6. Specific Famous Verses ──
    if (norm.includes("الكرسي")) {
      await handleTafsirLookup(2, 255);
      return;
    }

    const mentionedSurahs = detectMentionedSurahs(text);
    const targetSurah = mentionedSurahs.length > 0 ? mentionedSurahs[0].number : activeSurah;

    // Pattern: "2:255"
    const colonMatch = text.match(/(\d+)\s*:\s*(\d+)/);
    if (colonMatch) {
      await handleTafsirLookup(Number(colonMatch[1]), Number(colonMatch[2]));
      return;
    }

    // Pattern: "تفسير 5" or "آية 5"
    const ayahNumMatch = text.match(/(?:تفسير|اية|آية|معنى)\s*(\d+)/);
    if (ayahNumMatch) {
      await handleTafsirLookup(targetSurah, Number(ayahNumMatch[1]));
      return;
    }

    // Pattern: "البقرة 255"
    if (mentionedSurahs.length > 0) {
      const loneNum = text.match(/\b(\d+)\b/);
      if (loneNum && !text.includes("يوم") && !text.includes("ايام") && !text.includes("أيام")) {
        await handleTafsirLookup(mentionedSurahs[0].number, Number(loneNum[1]));
        return;
      }
    }

    // Pattern: "تفسير قل هو الله احد" or "تفسير سورة الإخلاص" or "معنى ..."
    if (norm.includes("تفسير") || norm.includes("معني") || norm.includes("شرح")) {
      await handlePhraseOrSurahTafsir(text, mentionedSurahs[0]?.number);
      return;
    }

    // ── 7. Similarities / Mutashabihat ──
    if (norm.includes("متشابه") || norm.includes("تشابه")) {
      await handleSimilarities(targetSurah);
      return;
    }

    // ── 8. Plan / Progress Calculation (supports days, months, years) ──
    if (
      norm.includes("خطه") ||
      norm.includes("جدول") ||
      norm.includes("تقدم") ||
      norm.includes("كام يوم") ||
      norm.includes("كم يوم") ||
      norm.includes("في سنه") ||
      norm.includes("في شهر") ||
      norm.includes("شهور") ||
      norm.includes("اشهر")
    ) {
      if (norm.includes("القران") && (norm.includes("سنه") || norm.includes("شهر") || norm.includes("شهور") || norm.includes("اشهر"))) {
        const remainingTotal = Math.max(0, TOTAL_QURAN_AYAHS - totalMemorizedAyahs);
        let totalDays = 365;
        let label = "سنة واحدة (365 يوماً)";
        const monthsMatch = norm.match(/(\d+)\s*(?:شهر|شهور|اشهر)/);
        if (monthsMatch) {
          const m = Math.max(1, Number(monthsMatch[1]));
          totalDays = m * 30;
          label = `${m} أشهر (${totalDays} يوماً)`;
        } else if (norm.includes("شهر")) {
          totalDays = 30;
          label = "شهر واحد (30 يوماً)";
        } else if (norm.includes("سنتين")) {
          totalDays = 730;
          label = "سنتين (730 يوماً)";
        }
        const ayahsPerDay = Math.max(1, Math.ceil(remainingTotal / totalDays));
        pushMessage({
          sender: "bot",
          verified: true,
          text: `خطة ختم القرآن الكريم حفظاً في ${label}:\n• المتبقي لك من المصحف: ${remainingTotal} آية\n• المعدل المطلوب: ${ayahsPerDay} آية يومياً تقريباً (مع تخصيص وقت ثابت يومياً لمراجعة القديم).`,
          applyTarget: ayahsPerDay <= 200 ? ayahsPerDay : undefined,
        });
        return;
      }

      const daysMatch = text.match(/(\d+)\s*(?:يوم|ايام|أيام)/);
      handlePlanSuggestion(targetSurah, daysMatch ? Number(daysMatch[1]) : undefined);
      return;
    }

    // ── 9. Juz Lookup ("الجزء 30", "جزء 15") ──
    const juzMatch = norm.match(/(?:الجزء|جزء)\s*(\d+)/);
    if (juzMatch) {
      const jNum = Number(juzMatch[1]);
      const jInfo = findJuzInfo(jNum);
      if (jInfo) {
        const surahsInJuz = SURAHS.filter((s) => s.juz === jNum).map((s) => s.name).join("، ");
        const startSurahObj = SURAHS.find((s) => s.name === jInfo.startSurah);
        pushMessage({
          sender: "bot",
          verified: true,
          text: `الجزء ${jInfo.juz} (يُعرف بـ «${jInfo.name}»):\n• يبدأ من: سورة ${jInfo.startSurah} — الآية ${jInfo.startAyah}\n• السور التي تبدأ فيه: ${surahsInJuz || "امتداد من السورة السابقة"}`,
          actionSurah: startSurahObj?.number,
          actionLabel: startSurahObj ? `افتح سورة ${startSurahObj.name}` : undefined,
        });
      } else {
        pushMessage({
          sender: "bot",
          verified: true,
          text: `القرآن الكريم يتكون من 30 جزءاً فقط (من 1 إلى 30).`,
        });
      }
      return;
    }

    // ── 10. Verified Knowledge Base Match (Tajweed, Memorization Methods, Sajdah, Site FAQ) ──
    const kbMatch = matchKnowledgeBase(norm);
    if (kbMatch) {
      const hintSurah = kbMatch.surahHint ? getSurahByNumber(kbMatch.surahHint) : null;
      pushMessage({
        sender: "bot",
        verified: true,
        text: kbMatch.answer,
        actionSurah: hintSurah?.number,
        actionLabel: hintSurah ? `افتح سورة ${hintSurah.name}` : undefined,
      });
      return;
    }

    // ── 11. Surah Facts / Comparison ──
    if (mentionedSurahs.length > 0) {
      handleVerifiedSurahFacts(mentionedSurahs.map((s) => s.number));
      return;
    }

    // ── 10. Explicit Quran Search ──
    if (text.startsWith("ابحث ") || text.startsWith("بحث ")) {
      const q = text.replace(/^(ابحث\s+عن|ابحث|بحث\s+عن|بحث)\s+/, "").trim();
      if (q) {
        await handleQuranSearch(q);
        return;
      }
    }

    // ── 11. Optional Gemini Free Tier (if user added key) ──
    setIsTyping(true);
    const geminiReply = await tryOptionalFreeGemini(text);
    setIsTyping(false);

    if (geminiReply) {
      pushMessage({ sender: "bot", text: geminiReply });
      return;
    }

    // ── 12. Smart Filter: Only auto-search Quran if query looks like actual Quranic Arabic, else politely guide ──
    const words = norm.split(" ").filter(Boolean);
    const hasColloquial = words.some((w) => COLLOQUIAL_STOPWORDS.includes(w));
    const isOutOfScope =
      norm.includes("حكم") ||
      norm.includes("فتوى") ||
      norm.includes("حلال") ||
      norm.includes("حرام") ||
      norm.includes("حديث") ||
      hasColloquial ||
      words.length > 5;

    if (isOutOfScope) {
      pushMessage({
        sender: "bot",
        verified: true,
        text: `لا أؤلف إجابات خارج المصادر الموثقة في الموقع. يمكنني مساعدتك بدقة في:\n• البحث في القرآن الكريم (ابدأ بـ «ابحث عن ...»)\n• تفسير آية (مثل: «البقرة 255» أو «تفسير 5»)\n• بيانات السور (مثل: «أطول سورة» أو «سورة الملك»)\n• خطط الحفظ والمتشابهات.`,
      });
      return;
    }

    await handleQuranSearch(text);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isTyping) return;
    const q = input;
    setInput("");
    void processUserQuery(q);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      dragRef.current.moved = true;
    }
    const maxX = Math.max(10, window.innerWidth - 70);
    const maxY = Math.max(10, window.innerHeight - 70);
    const nextX = Math.max(8, Math.min(maxX, dragRef.current.origX + dx));
    const nextY = Math.max(8, Math.min(maxY, dragRef.current.origY + dy));
    setPos({ x: nextX, y: nextY });
  };

  const handlePointerUp = () => {
    if (!dragRef.current) return;
    const wasMoved = dragRef.current.moved;
    dragRef.current = null;
    if (wasMoved) {
      try {
        localStorage.setItem("tawazon_bot_pos_v1", JSON.stringify(pos));
      } catch {}
    } else {
      setIsOpen((v) => !v);
    }
  };

  if (isHidden) {
    return (
      <button
        onClick={() => setIsHidden(false)}
        style={{
          position: "fixed",
          bottom: "82px",
          left: "10px",
          zIndex: 9000,
          width: "36px",
          height: "36px",
          borderRadius: "50%",
          border: "1px solid var(--bg-accent)",
          backgroundColor: "var(--bg-card)",
          color: "var(--brand)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
          opacity: 0.85,
        }}
        title="إظهار المساعد الذكي"
      >
        <Bot size={18} />
      </button>
    );
  }

  return (
    <>
      <div
        data-tour="assistant-fab"
        style={{
          position: "fixed",
          left: `${pos.x}px`,
          top: `${pos.y}px`,
          zIndex: 9000,
          display: "flex",
          alignItems: "center",
          gap: "4px",
        }}
      >
        <button
          className="assistant-fab-btn"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            padding: "10px 14px",
            borderRadius: "999px",
            border: "none",
            backgroundColor: "var(--brand)",
            color: "#FFFFFF",
            fontSize: "13px",
            fontWeight: "800",
            cursor: "grab",
            touchAction: "none",
            boxShadow: "0 8px 22px rgba(17, 91, 61, 0.35)",
          }}
          title="اسحب لتحريك المساعد أو اضغط للفتح"
        >
          {isOpen ? <X size={17} /> : <Bot size={17} />}
          <span className="assistant-fab-label">{isOpen ? "إغلاق" : "المساعد الذكي"}</span>
        </button>
        {!isOpen && (
          <button
            onClick={() => setIsHidden(true)}
            style={{
              width: "24px",
              height: "24px",
              borderRadius: "50%",
              border: "1px solid var(--bg-accent)",
              backgroundColor: "var(--bg-card)",
              color: "var(--text-muted)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              fontSize: "11px",
              boxShadow: "0 2px 8px rgba(0,0,0,0.12)",
            }}
            title="إخفاء الزر مؤقتاً"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {isOpen && (
        <div
          style={{
            position: "fixed",
            bottom: "80px",
            left: "16px",
            width: "min(400px, calc(100vw - 32px))",
            height: "520px",
            maxHeight: "calc(100vh - 110px)",
            zIndex: 9100,
            backgroundColor: "var(--bg-card)",
            border: "1.5px solid var(--bg-accent)",
            borderRadius: "22px",
            boxShadow: "0 20px 50px rgba(0, 0, 0, 0.22)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "14px 16px",
              backgroundColor: "var(--brand)",
              color: "#FFFFFF",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <Sparkles size={18} />
              <div>
                <div style={{ fontSize: "14px", fontWeight: "800" }}>مساعد توازن الذكي</div>
                <div style={{ fontSize: "11px", opacity: 0.85 }}>
                  السورة الحالية: {surahMeta.name} • معلومات موثقة 100%
                </div>
              </div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              style={{
                background: "rgba(255,255,255,0.16)",
                border: "none",
                borderRadius: "8px",
                width: "28px",
                height: "28px",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <X size={16} />
            </button>
          </div>

          <div
            style={{
              padding: "10px 12px",
              display: "flex",
              gap: "6px",
              flexWrap: "wrap",
              borderBottom: "1px solid var(--bg-accent)",
              backgroundColor: "var(--bg-primary)",
            }}
          >
            <button onClick={() => void handleSimilarities(activeSurah)} style={chipStyle}>
              <GitCompare size={13} />
              <span>متشابهات {surahMeta.name}</span>
            </button>
            <button onClick={() => handlePlanSuggestion(activeSurah, 7)} style={chipStyle}>
              <Calendar size={13} />
              <span>خطة حفظ السورة</span>
            </button>
            <button onClick={() => handleVerifiedSurahFacts([activeSurah])} style={chipStyle}>
              <BookOpen size={13} />
              <span>بيانات السورة</span>
            </button>
          </div>

          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.sender === "user" ? "flex-start" : "flex-end",
                  maxWidth: "88%",
                  padding: "10px 14px",
                  borderRadius: "14px",
                  backgroundColor: m.sender === "user" ? "var(--brand)" : "var(--bg-primary)",
                  color: m.sender === "user" ? "#FFFFFF" : "var(--text-main)",
                  border: m.sender === "user" ? "none" : "1px solid var(--bg-accent)",
                  fontSize: "13px",
                  lineHeight: "1.75",
                  whiteSpace: "pre-line",
                }}
              >
                <div>{m.text}</div>

                {m.verified && m.sender === "bot" && (
                  <div
                    style={{
                      marginTop: "6px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "10px",
                      fontWeight: "700",
                      color: "var(--brand)",
                      opacity: 0.9,
                    }}
                  >
                    <ShieldCheck size={12} />
                    <span>معلومة موثقة من النص القرآني والمصدر المعتمد</span>
                  </div>
                )}

                {m.actionSurah && m.actionLabel && (
                  <div style={{ marginTop: "8px" }}>
                    <button
                      onClick={() => {
                        onOpenSurah(m.actionSurah!, "recite");
                        setIsOpen(false);
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "6px 10px",
                        borderRadius: "8px",
                        border: "none",
                        backgroundColor: "var(--brand)",
                        color: "#fff",
                        fontSize: "12px",
                        fontWeight: "700",
                        cursor: "pointer",
                      }}
                    >
                      <span>{m.actionLabel}</span>
                      <ArrowLeft size={13} />
                    </button>
                  </div>
                )}

                {m.applyTarget && (
                  <div style={{ marginTop: "8px" }}>
                    <button
                      onClick={() => {
                        onSetDailyTarget(m.applyTarget!);
                        pushMessage({
                          sender: "bot",
                          verified: true,
                          text: `تم تحديث هدفك اليومي إلى ${m.applyTarget} آيات يومياً بنجاح.`,
                        });
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        padding: "6px 10px",
                        borderRadius: "8px",
                        border: "none",
                        backgroundColor: "var(--gold)",
                        color: "#fff",
                        fontSize: "12px",
                        fontWeight: "700",
                        cursor: "pointer",
                      }}
                    >
                      <span>تطبيق الخطة ({m.applyTarget} آيات/يوم)</span>
                    </button>
                  </div>
                )}
              </div>
            ))}

            {isTyping && (
              <div style={{ fontSize: "12px", color: "var(--text-muted)", alignSelf: "flex-end" }}>
                جاري التحقق من المصادر القرآنية...
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            style={{
              padding: "10px 12px",
              borderTop: "1px solid var(--bg-accent)",
              backgroundColor: "var(--bg-primary)",
              display: "flex",
              gap: "8px",
              alignItems: "center",
            }}
          >
            <Search size={16} color="var(--text-muted)" />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="اسأل عن آية، سورة، متشابهات، خطة حفظ، أو «أطول سورة»..."
              style={{
                flex: 1,
                border: "none",
                backgroundColor: "transparent",
                color: "var(--text-main)",
                fontSize: "13px",
                outline: "none",
              }}
            />
            <button
              type="submit"
              disabled={!input.trim() || isTyping}
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "var(--brand)",
                color: "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                opacity: !input.trim() || isTyping ? 0.5 : 1,
              }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </>
  );
};

const chipStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "5px 10px",
  borderRadius: "999px",
  border: "1px solid var(--bg-accent)",
  backgroundColor: "var(--bg-card)",
  color: "var(--brand)",
  fontSize: "11px",
  fontWeight: "700",
  cursor: "pointer",
};
