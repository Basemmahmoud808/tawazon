import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { obfuscate, deobfuscate } from "./useLocalStorage";
import { SURAHS, getSurahByNumber } from "../data/surahs";

export type MemorizedMap = Record<number, number[]>;

export interface ReviewEntry {
  lastReviewed: string; // YYYY-MM-DD
  nextReview: string;   // YYYY-MM-DD
  intervalDays: number;
  level: number;
}

export type ReviewScheduleMap = Record<number, ReviewEntry>;

export interface DailyMemoPlan {
  planName: string;
  direction: "juz_amma_up" | "baqarah_down" | "custom";
  customSurahs: number[];
  dailyTargetAyahs: number;
  reviewTargetAyahs: number;
  studyDays: number[]; // 0=Sun..6=Sat
  reminderTime: string; // HH:MM
  todayDate: string;
  todayMemorizedCount: number;
  todayReviewedSurahs: number[];
  streak: number;
  lastActiveDate: string;
  activeSurah: number;
  activeAyah: number;
  reciterId: string;
}

export function getTodayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysISO(baseISO: string, days: number): string {
  const d = new Date(`${baseISO}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getYesterdayISO(): string {
  return addDaysISO(getTodayISO(), -1);
}

const DEFAULT_PLAN: DailyMemoPlan = {
  planName: "خطتي لحفظ القرآن الكريم",
  direction: "juz_amma_up",
  customSurahs: [],
  dailyTargetAyahs: 5,
  reviewTargetAyahs: 10,
  studyDays: [0, 1, 2, 3, 4, 5, 6],
  reminderTime: "18:00",
  todayDate: getTodayISO(),
  todayMemorizedCount: 0,
  todayReviewedSurahs: [],
  streak: 0,
  lastActiveDate: "",
  activeSurah: 78,
  activeAyah: 1,
  reciterId: "ar.husary",
};

function lsGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(deobfuscate(raw)) as T;
  } catch {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}

function lsSet(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, obfuscate(JSON.stringify(value)));
  } catch {}
}

export function useQuranMemorization(userId: string) {
  const [memorizedAyahs, setMemorizedAyahsRaw] = useState<MemorizedMap>({});
  const [recitedAyahs, setRecitedAyahsRaw] = useState<MemorizedMap>({});
  const [reviewedAyahs, setReviewedAyahsRaw] = useState<MemorizedMap>({});
  const [reviewSchedule, setReviewScheduleRaw] = useState<ReviewScheduleMap>({});
  const [plan, setPlanRaw] = useState<DailyMemoPlan>(DEFAULT_PLAN);
  const [isReady, setIsReady] = useState(false);

  const keys = useMemo(
    () => ({
      memorized: `tawazon_${userId}_quran_memorized_v1`,
      recited: `tawazon_${userId}_quran_recited_v1`,
      reviewed: `tawazon_${userId}_quran_reviewed_v1`,
      reviews: `tawazon_${userId}_quran_reviews_v1`,
      plan: `tawazon_${userId}_quran_plan_v1`,
    }),
    [userId]
  );

  const readyRef = useRef(false);
  useEffect(() => {
    readyRef.current = isReady;
  }, [isReady]);

  const normalizePlanForToday = useCallback((p: DailyMemoPlan): DailyMemoPlan => {
    const merged: DailyMemoPlan = { ...DEFAULT_PLAN, ...p };
    const today = getTodayISO();
    if (merged.todayDate === today) return merged;
    const yesterday = getYesterdayISO();
    const keepStreak =
      merged.lastActiveDate === yesterday || merged.lastActiveDate === today;
    return {
      ...merged,
      todayDate: today,
      todayMemorizedCount: 0,
      todayReviewedSurahs: [],
      streak: keepStreak ? merged.streak : 0,
    };
  }, []);

  // Load from localStorage & sync Firestore (including guest migration on first sign-in)
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setIsReady(false);

    let loadedMem = lsGet<MemorizedMap>(keys.memorized, {});
    const loadedRecited = lsGet<MemorizedMap>(keys.recited, {});
    const loadedReviewed = lsGet<MemorizedMap>(keys.reviewed, {});
    let loadedRev = lsGet<ReviewScheduleMap>(keys.reviews, {});
    let loadedPlan = normalizePlanForToday(lsGet<DailyMemoPlan>(keys.plan, DEFAULT_PLAN));

    const hasAccountLocal =
      userId !== "guest" &&
      Boolean(
        localStorage.getItem(keys.memorized) ||
          localStorage.getItem(keys.plan) ||
          localStorage.getItem(keys.reviews)
      );

    setMemorizedAyahsRaw(loadedMem);
    setRecitedAyahsRaw(loadedRecited);
    setReviewedAyahsRaw(loadedReviewed);
    setReviewScheduleRaw(loadedRev);
    setPlanRaw(loadedPlan);
    setIsReady(true);

    if (userId !== "guest" && db) {
      const docRef = doc(db, "users", userId);
      getDoc(docRef)
        .then((snap) => {
          if (cancelled) return;
          if (!snap.exists()) {
            if (!hasAccountLocal) {
              const gMem = lsGet<MemorizedMap>("tawazon_guest_quran_memorized_v1", {});
              const gRev = lsGet<ReviewScheduleMap>("tawazon_guest_quran_reviews_v1", {});
              const gPlan = normalizePlanForToday(
                lsGet<DailyMemoPlan>("tawazon_guest_quran_plan_v1", DEFAULT_PLAN)
              );
              if (Object.keys(gMem).length > 0 || Object.keys(gRev).length > 0) {
                loadedMem = gMem;
                loadedRev = gRev;
                loadedPlan = gPlan;
                setMemorizedAyahsRaw(loadedMem);
                setReviewScheduleRaw(loadedRev);
                setPlanRaw(loadedPlan);
                lsSet(keys.memorized, loadedMem);
                lsSet(keys.reviews, loadedRev);
                lsSet(keys.plan, loadedPlan);
              }
            }
            setDoc(
              docRef,
              {
                quranMemorized: loadedMem,
                quranReviews: loadedRev,
                quranPlan: loadedPlan,
                updatedAt: Date.now(),
              },
              { merge: true }
            ).catch(() => {});
            return;
          }
          const d = snap.data();
          if (d.quranMemorized && typeof d.quranMemorized === "object") {
            setMemorizedAyahsRaw(d.quranMemorized);
            lsSet(keys.memorized, d.quranMemorized);
          }
          if (d.quranRecited && typeof d.quranRecited === "object") {
            setRecitedAyahsRaw(d.quranRecited);
            lsSet(keys.recited, d.quranRecited);
          }
          if (d.quranReviewed && typeof d.quranReviewed === "object") {
            setReviewedAyahsRaw(d.quranReviewed);
            lsSet(keys.reviewed, d.quranReviewed);
          }
          if (d.quranReviews && typeof d.quranReviews === "object") {
            setReviewScheduleRaw(d.quranReviews);
            lsSet(keys.reviews, d.quranReviews);
          }
          if (d.quranPlan && typeof d.quranPlan === "object") {
            const normalized = normalizePlanForToday({ ...DEFAULT_PLAN, ...d.quranPlan });
            setPlanRaw(normalized);
            lsSet(keys.plan, normalized);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [userId, keys, normalizePlanForToday]);

  const persist = useCallback(
    (field: string, lsKey: string, value: unknown) => {
      lsSet(lsKey, value);
      if (userId !== "guest" && db) {
        setDoc(doc(db, "users", userId), { [field]: value, updatedAt: Date.now() }, { merge: true }).catch(() => {});
      }
    },
    [userId]
  );

  const updateMemorized = useCallback(
    (updater: (prev: MemorizedMap) => MemorizedMap) => {
      setMemorizedAyahsRaw((prev) => {
        const next = updater(prev);
        if (readyRef.current) persist("quranMemorized", keys.memorized, next);
        return next;
      });
    },
    [persist, keys.memorized]
  );

  const updateRecited = useCallback(
    (updater: (prev: MemorizedMap) => MemorizedMap) => {
      setRecitedAyahsRaw((prev) => {
        const next = updater(prev);
        if (readyRef.current) persist("quranRecited", keys.recited, next);
        return next;
      });
    },
    [persist, keys.recited]
  );

  const updateReviewed = useCallback(
    (updater: (prev: MemorizedMap) => MemorizedMap) => {
      setReviewedAyahsRaw((prev) => {
        const next = updater(prev);
        if (readyRef.current) persist("quranReviewed", keys.reviewed, next);
        return next;
      });
    },
    [persist, keys.reviewed]
  );

  const updateReviews = useCallback(
    (updater: (prev: ReviewScheduleMap) => ReviewScheduleMap) => {
      setReviewScheduleRaw((prev) => {
        const next = updater(prev);
        if (readyRef.current) persist("quranReviews", keys.reviews, next);
        return next;
      });
    },
    [persist, keys.reviews]
  );

  const updatePlan = useCallback(
    (updater: (prev: DailyMemoPlan) => DailyMemoPlan) => {
      setPlanRaw((prev) => {
        const next = normalizePlanForToday(updater(prev));
        if (readyRef.current) persist("quranPlan", keys.plan, next);
        return next;
      });
    },
    [persist, keys.plan, normalizePlanForToday]
  );

  const bumpTodayProgress = useCallback(
    (addedAyahs: number) => {
      if (addedAyahs <= 0) return;
      const today = getTodayISO();
      const yesterday = getYesterdayISO();
      updatePlan((prev) => {
        const isNewDayActivity = prev.lastActiveDate !== today;
        const nextStreak = isNewDayActivity
          ? prev.lastActiveDate === yesterday
            ? prev.streak + 1
            : 1
          : Math.max(1, prev.streak);
        return {
          ...prev,
          todayMemorizedCount: prev.todayMemorizedCount + addedAyahs,
          lastActiveDate: today,
          streak: nextStreak,
        };
      });
    },
    [updatePlan]
  );

  const scheduleSurahIfNew = useCallback(
    (surahNumber: number) => {
      const today = getTodayISO();
      updateReviews((prev) => {
        if (prev[surahNumber]) return prev;
        return {
          ...prev,
          [surahNumber]: {
            lastReviewed: today,
            nextReview: addDaysISO(today, 1),
            intervalDays: 1,
            level: 1,
          },
        };
      });
    },
    [updateReviews]
  );

  const toggleAyahMemorized = useCallback(
    (surahNumber: number, ayahNumber: number) => {
      let delta = 0;
      updateMemorized((prev) => {
        const current = prev[surahNumber] || [];
        const exists = current.includes(ayahNumber);
        const updatedList = exists
          ? current.filter((a) => a !== ayahNumber)
          : [...current, ayahNumber].sort((a, b) => a - b);
        delta = exists ? 0 : 1;
        return { ...prev, [surahNumber]: updatedList };
      });
      if (delta > 0) {
        bumpTodayProgress(delta);
        scheduleSurahIfNew(surahNumber);
      }
    },
    [updateMemorized, bumpTodayProgress, scheduleSurahIfNew]
  );

  const markRangeMemorized = useCallback(
    (surahNumber: number, fromAyah: number, toAyah: number, memorized: boolean) => {
      const meta = getSurahByNumber(surahNumber);
      const start = Math.max(1, Math.min(fromAyah, toAyah));
      const end = Math.min(meta.ayahCount, Math.max(fromAyah, toAyah));
      let addedCount = 0;

      updateMemorized((prev) => {
        const currentSet = new Set(prev[surahNumber] || []);
        for (let a = start; a <= end; a++) {
          if (memorized) {
            if (!currentSet.has(a)) {
              currentSet.add(a);
              addedCount++;
            }
          } else {
            currentSet.delete(a);
          }
        }
        return {
          ...prev,
          [surahNumber]: Array.from(currentSet).sort((a, b) => a - b),
        };
      });

      if (memorized && addedCount > 0) {
        bumpTodayProgress(addedCount);
        scheduleSurahIfNew(surahNumber);
      }
    },
    [updateMemorized, bumpTodayProgress, scheduleSurahIfNew]
  );

  const markSurahMemorized = useCallback(
    (surahNumber: number, memorized: boolean) => {
      const meta = getSurahByNumber(surahNumber);
      markRangeMemorized(surahNumber, 1, meta.ayahCount, memorized);
    },
    [markRangeMemorized]
  );

  const recordReview = useCallback(
    (surahNumber: number, quality: "mastered" | "needs_practice") => {
      const today = getTodayISO();
      const yesterday = getYesterdayISO();
      updateReviews((prev) => {
        const cur = prev[surahNumber] || {
          lastReviewed: today,
          nextReview: today,
          intervalDays: 1,
          level: 1,
        };
        const nextLevel = quality === "mastered" ? Math.min(6, cur.level + 1) : 1;
        const intervals = [1, 1, 3, 7, 14, 30, 60];
        const nextInterval = quality === "mastered" ? intervals[nextLevel] || 30 : 1;
        return {
          ...prev,
          [surahNumber]: {
            lastReviewed: today,
            nextReview: addDaysISO(today, nextInterval),
            intervalDays: nextInterval,
            level: nextLevel,
          },
        };
      });

      updatePlan((prev) => {
        const reviewedSet = new Set(prev.todayReviewedSurahs);
        reviewedSet.add(surahNumber);
        const isNewDayActivity = prev.lastActiveDate !== today;
        const nextStreak = isNewDayActivity
          ? prev.lastActiveDate === yesterday
            ? prev.streak + 1
            : 1
          : Math.max(1, prev.streak);
        return {
          ...prev,
          todayReviewedSurahs: Array.from(reviewedSet),
          lastActiveDate: today,
          streak: nextStreak,
        };
      });
    },
    [updateReviews, updatePlan]
  );

  const recordRecitedAyah = useCallback(
    (surahNumber: number, ayahNumber: number) => {
      const today = getTodayISO();
      const yesterday = getYesterdayISO();

      updateRecited((prev) => {
        const set = new Set(prev[surahNumber] || []);
        if (set.has(ayahNumber)) return prev;
        set.add(ayahNumber);
        return {
          ...prev,
          [surahNumber]: Array.from(set).sort((a, b) => a - b),
        };
      });

      let newlyMemorized = false;
      updateMemorized((prev) => {
        const set = new Set(prev[surahNumber] || []);
        if (set.has(ayahNumber)) return prev;
        newlyMemorized = true;
        set.add(ayahNumber);
        return {
          ...prev,
          [surahNumber]: Array.from(set).sort((a, b) => a - b),
        };
      });

      updatePlan((prev) => {
        const isNewDayActivity = prev.lastActiveDate !== today;
        const nextStreak = isNewDayActivity
          ? prev.lastActiveDate === yesterday
            ? prev.streak + 1
            : 1
          : Math.max(1, prev.streak);
        return {
          ...prev,
          todayMemorizedCount: newlyMemorized
            ? prev.todayMemorizedCount + 1
            : prev.todayMemorizedCount,
          lastActiveDate: today,
          streak: nextStreak,
        };
      });
    },
    [updateRecited, updateMemorized, updatePlan]
  );

  const recordReviewedAyahs = useCallback(
    (surahNumber: number, ayahNumbers: number[]) => {
      if (ayahNumbers.length === 0) return;
      updateReviewed((prev) => {
        const set = new Set(prev[surahNumber] || []);
        for (const a of ayahNumbers) set.add(a);
        return {
          ...prev,
          [surahNumber]: Array.from(set).sort((a, b) => a - b),
        };
      });
    },
    [updateReviewed]
  );

  const setActivePosition = useCallback(
    (surahNumber: number, ayahNumber = 1) => {
      updatePlan((prev) => ({
        ...prev,
        activeSurah: surahNumber,
        activeAyah: ayahNumber,
      }));
    },
    [updatePlan]
  );

  const setDailyTarget = useCallback(
    (target: number) => {
      updatePlan((prev) => ({ ...prev, dailyTargetAyahs: Math.max(1, Math.min(200, target)) }));
    },
    [updatePlan]
  );

  const setReciterId = useCallback(
    (reciterId: string) => {
      updatePlan((prev) => ({ ...prev, reciterId }));
    },
    [updatePlan]
  );

  const updateCustomPlan = useCallback(
    (patch: Partial<DailyMemoPlan>) => {
      updatePlan((prev) => ({ ...prev, ...patch }));
    },
    [updatePlan]
  );

  const stats = useMemo(() => {
    let totalMemorizedAyahs = 0;
    let totalRecitedAyahs = 0;
    let totalReviewedAyahs = 0;
    let completedSurahsCount = 0;
    let inProgressSurahsCount = 0;

    for (const s of SURAHS) {
      const count = (memorizedAyahs[s.number] || []).length;
      totalMemorizedAyahs += count;
      totalRecitedAyahs += (recitedAyahs[s.number] || []).length;
      totalReviewedAyahs += (reviewedAyahs[s.number] || []).length;
      if (count >= s.ayahCount) completedSurahsCount++;
      else if (count > 0) inProgressSurahsCount++;
    }

    const totalQuranAyahs = 6236;
    const memorizedRatio = totalMemorizedAyahs / totalQuranAyahs;
    const recitedRatio = totalRecitedAyahs / totalQuranAyahs;
    const reviewedRatio = totalReviewedAyahs / totalQuranAyahs;
    const overallProgressPercent = Math.min(
      100,
      Number(((memorizedRatio * 0.5 + recitedRatio * 0.3 + reviewedRatio * 0.2) * 100).toFixed(2))
    );

    const today = getTodayISO();
    const dueReviews = Object.entries(reviewSchedule)
      .map(([numStr, entry]) => ({ surahNumber: Number(numStr), ...entry }))
      .filter((item) => {
        const count = (memorizedAyahs[item.surahNumber] || []).length;
        return count > 0 && item.nextReview <= today;
      })
      .sort((a, b) => a.nextReview.localeCompare(b.nextReview));

    return {
      totalMemorizedAyahs,
      totalRecitedAyahs,
      totalReviewedAyahs,
      overallProgressPercent,
      completedSurahsCount,
      inProgressSurahsCount,
      dueReviews,
    };
  }, [memorizedAyahs, recitedAyahs, reviewedAyahs, reviewSchedule]);

  return {
    isReady,
    memorizedAyahs,
    recitedAyahs,
    reviewedAyahs,
    reviewSchedule,
    plan,
    stats,
    toggleAyahMemorized,
    markRangeMemorized,
    markSurahMemorized,
    recordReview,
    recordRecitedAyah,
    recordReviewedAyahs,
    setActivePosition,
    setDailyTarget,
    setReciterId,
    updateCustomPlan,
  };
}
