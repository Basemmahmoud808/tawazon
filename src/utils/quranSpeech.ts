export interface TokenizedWord {
  index: number;
  original: string;
  normalized: string;
  ayahNumber?: number;
}

export type WordMatchStatus = "pending" | "current" | "correct" | "wrong";

export interface WordMistake {
  index: number;
  expected: string;
  spoken: string;
  ayahNumber?: number;
}

export interface AlignmentResult {
  statuses: WordMatchStatus[];
  mistakes: WordMistake[];
  matchedCount: number;
  currentIndex: number;
  lastMatchedIndex: number;
  hasActiveError: boolean;
  activeErrorSpoken: string;
  activeErrorAttempts: number;
  accuracy: number;
  isComplete: boolean;
}

const UTHMANI_IMLAI_MAP: Record<string, string> = {
  "الصلوه": "الصلاه",
  "الزكوه": "الزكاه",
  "الحيوه": "الحياه",
  "الغدوه": "الغداه",
  "مشكوه": "مشكاه",
  "الربوا": "الربا",
  "العلمين": "العالمين",
  "السموت": "السماوات",
  "سموت": "سماوات",
  "ملك": "مالك",
  "الصراط": "السراط",
  "صراط": "سراط",
  "اولئك": "اوليك",
  "اولايك": "اوليك",
  "اوليك": "اولئك",
  "الرحمن": "الرحمان",
  "ذالك": "ذلك",
  "هاذا": "هذا",
  "هاذه": "هذه",
  "هاولاء": "هولاء",
  "لاكن": "لكن",
  "الاه": "اله",
  "الاله": "الاله",
  "طه": "طاها",
  "يس": "ياسين",
  "الم": "الف لام ميم",
  "باسم": "بسم",
};

export function normalizeQuranicArabic(text: string): string {
  const cleaned = text
    // Preserve alif maqsura + dagger alif (e.g. مُوسَىٰ -> موسي) before converting dagger alif
    .replace(/ى\u0670/g, "ي")
    // Convert standalone/medial Uthmani dagger alif (e.g. الْكِتَٰبُ, قَٰلَ) to regular alif
    .replace(/\u0670/g, "ا")
    // Remove Uthmani small high letters / zero / pause marks & diacritics
    .replace(/[\u0610-\u061A\u064B-\u065F\u06D6-\u06ED\u0640\u06DF\u06E0\u06E2\u06E5\u06E6]/g, "")
    .replace(/[ٱأإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[ؤئء]/g, "ا")
    .replace(/[^\u0621-\u064A\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned
    .split(" ")
    .map((w) => UTHMANI_IMLAI_MAP[w] || w)
    .join(" ");
}

export function tokenizeAyahWords(uthmaniText: string, ayahNumber?: number): TokenizedWord[] {
  return uthmaniText
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((original, index) => ({
      index,
      original,
      normalized: normalizeQuranicArabic(original),
      ayahNumber,
    }))
    .filter((w) => w.normalized.length > 0);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[b.length];
}

export function wordsMatch(expectedNorm: string, spokenNorm: string): boolean {
  if (!expectedNorm || !spokenNorm) return false;
  if (expectedNorm === spokenNorm) return true;
  if (UTHMANI_IMLAI_MAP[expectedNorm] === spokenNorm) return true;
  if (UTHMANI_IMLAI_MAP[spokenNorm] === expectedNorm) return true;

  const maxLen = Math.max(expectedNorm.length, spokenNorm.length);
  // Strict exact matching (plus explicit Uthmani map) so distinct Quranic words
  // like "الناس" vs "الخناس" or "الذي" vs "الذين" are never falsely accepted.
  if (maxLen < 8) return false;

  const dist = levenshtein(expectedNorm, spokenNorm);
  if (
    dist <= 1 &&
    expectedNorm[0] === spokenNorm[0] &&
    expectedNorm[expectedNorm.length - 1] === spokenNorm[spokenNorm.length - 1]
  ) {
    return true;
  }
  return false;
}

/**
 * Strict self-correcting continuous alignment:
 * - Never skips past an unspoken or mispronounced word.
 * - Words remain hidden until pronounced correctly.
 * - Allows re-reading already-matched words in the current ayah (ayah restart forgiveness)
 *   without recording false mistakes.
 * - Only the current expected word `tIdx` can ever be marked `"wrong"` while awaiting retry;
 *   all words `< tIdx` are guaranteed `"correct"`.
 */
export function alignSpokenWithTarget(
  targetWords: TokenizedWord[],
  spokenTranscript: string
): AlignmentResult {
  const total = targetWords.length;
  const statuses: WordMatchStatus[] = Array(total).fill("pending");
  const mistakes: WordMistake[] = [];
  const mistakeIndexMap = new Map<number, number>();

  const spokenTokens = normalizeQuranicArabic(spokenTranscript)
    .split(" ")
    .filter(Boolean);

  let tIdx = 0;
  let sIdx = 0;
  let lastMatchedIndex = -1;
  let hasActiveError = false;
  let activeErrorSpoken = "";
  let activeErrorAttempts = 0;

  while (tIdx < total && sIdx < spokenTokens.length) {
    const expected = targetWords[tIdx];
    const spoken = spokenTokens[sIdx];

    // Exact or allowed fuzzy match at current expected word
    if (wordsMatch(expected.normalized, spoken)) {
      statuses[tIdx] = "correct";
      lastMatchedIndex = tIdx;
      hasActiveError = false;
      activeErrorSpoken = "";
      activeErrorAttempts = 0;
      tIdx++;
      sIdx++;
      continue;
    }

    // Check if 2 spoken tokens merge into 1 Quranic word (e.g., "عن ما" -> "عم", "يا ايها" -> "ياايها")
    if (
      sIdx + 1 < spokenTokens.length &&
      wordsMatch(expected.normalized, `${spoken}${spokenTokens[sIdx + 1]}`)
    ) {
      statuses[tIdx] = "correct";
      lastMatchedIndex = tIdx;
      hasActiveError = false;
      activeErrorSpoken = "";
      activeErrorAttempts = 0;
      tIdx++;
      sIdx += 2;
      continue;
    }

    // Skip repeated stuttered word from STT only when not already in an active error state
    if (!hasActiveError && sIdx > 0 && spoken === spokenTokens[sIdx - 1]) {
      sIdx++;
      continue;
    }

    // Strict stutter forgiveness: only ignore an immediate repeat of the just-matched word
    // when not in an active error state. Any other mismatch at tIdx is flagged accurately.
    if (
      !hasActiveError &&
      tIdx - 1 >= 0 &&
      wordsMatch(targetWords[tIdx - 1].normalized, spoken)
    ) {
      sIdx++;
      continue;
    }

    // Ignore unfinished partial word prefix still being spoken live at the tail
    if (
      sIdx === spokenTokens.length - 1 &&
      spoken.length >= 1 &&
      expected.normalized.startsWith(spoken)
    ) {
      sIdx++;
      continue;
    }

    // Wrong word spoken at tIdx: mark tIdx wrong, count attempt for shake, and deduplicate mistakes
    hasActiveError = true;
    activeErrorSpoken = spoken;
    activeErrorAttempts += 1;
    if (!mistakeIndexMap.has(tIdx)) {
      mistakes.push({
        index: tIdx,
        expected: expected.original,
        spoken,
        ayahNumber: expected.ayahNumber,
      });
      mistakeIndexMap.set(tIdx, mistakes.length - 1);
    } else {
      const existingIdx = mistakeIndexMap.get(tIdx)!;
      const existingSpoken = mistakes[existingIdx].spoken;
      const parts = existingSpoken.split(" ").filter(Boolean);
      if (parts.length < 4 && parts[parts.length - 1] !== spoken) {
        mistakes[existingIdx].spoken = `${existingSpoken} ${spoken}`;
      }
    }
    sIdx++;
  }

  if (tIdx < total) {
    statuses[tIdx] = hasActiveError ? "wrong" : "current";
  }

  const matchedCount = statuses.filter((s) => s === "correct").length;
  const totalAttempts = matchedCount + mistakes.length;
  const accuracy =
    totalAttempts > 0 ? Math.round((matchedCount / totalAttempts) * 100) : 100;

  return {
    statuses,
    mistakes,
    matchedCount,
    currentIndex: Math.min(tIdx, total),
    lastMatchedIndex,
    hasActiveError,
    activeErrorSpoken,
    activeErrorAttempts,
    accuracy,
    isComplete: tIdx >= total,
  };
}
