/**
 * useAppData — Hook لإدارة بيانات المستخدم في توازن
 *
 * يجمع كل منطق تحميل وحفظ البيانات (عادات، أيام التحدي، السجلات اليومية)
 * من LocalStorage وFirestore في مكان واحد بعيداً عن App.tsx.
 *
 * الأولوية: LocalStorage (offline-first) ← Firestore (online sync)
 * ويدعم نقل بيانات الضيف تلقائياً عند تسجيل الدخول لأول مرة.
 */
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "../firebase";
import { obfuscate, deobfuscate } from "./useLocalStorage";
import type { Habit } from "../components/HabitTracker";
import type { DailyLog } from "../components/HistoryArchive";

const DEFAULT_HABITS: Habit[] = [
  { id: "1", name: "شرب كوب من الماء عند الاستيقاظ", completed: false, category: "physical" },
  { id: "2", name: "التنفس بعمق لمدة دقيقتين", completed: false, category: "mindfulness" },
  { id: "3", name: "كتابة فكرة امتنان واحدة", completed: false, category: "mental" },
];

const DEFAULT_TITLE = "التزام بالرياضة والقراءة اليومية";

// ─── Helpers لقراءة/كتابة localStorage بأمان ─────────────────────────────────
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

function hasAnyStoredKey(keys: { habits: string; days: string; start: string; title: string; logs: string }): boolean {
  try {
    return !!(
      localStorage.getItem(keys.habits) ||
      localStorage.getItem(keys.days) ||
      localStorage.getItem(keys.logs) ||
      localStorage.getItem(keys.title)
    );
  } catch {
    return false;
  }
}

// ─── Hook رئيسي ──────────────────────────────────────────────────────────────
export function useAppData(userId: string) {
  const [habits, setHabitsRaw] = useState<Habit[]>(DEFAULT_HABITS);
  const [daysCompleted, setDaysCompletedRaw] = useState<boolean[]>(Array(90).fill(false));
  const [challengeStartDate, setChallengeStartDateRaw] = useState<string>(() => new Date().toISOString());
  const [challengeTitle, setChallengeTitleRaw] = useState<string>(DEFAULT_TITLE);
  const [dailyLogs, setDailyLogsRaw] = useState<DailyLog[]>([]);
  const [isDataReady, setIsDataReady] = useState(false);

  const keys = useMemo(() => ({
    habits: `tawazon_${userId}_habits`,
    days:   `tawazon_${userId}_90day_completion_v6`,
    start:  `tawazon_${userId}_90day_start_date`,
    title:  `tawazon_${userId}_90day_challenge_title`,
    logs:   `tawazon_${userId}_daily_logs`,
  }), [userId]);

  const readyRef = useRef(false);
  useEffect(() => {
    readyRef.current = isDataReady;
  }, [isDataReady]);

  // ─── تحميل عند تغيير المستخدم ──────────────────────────────────────────────
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setIsDataReady(false);

    const accountHasLocal = userId !== "guest" && hasAnyStoredKey(keys);

    // 1. تحميل من LocalStorage أولاً (فوري)
    let loadedHabits = lsGet<Habit[]>(keys.habits, DEFAULT_HABITS);
    let loadedDays   = lsGet<boolean[]>(keys.days, Array(90).fill(false));
    let loadedStart  = lsGet<string>(keys.start, new Date().toISOString());
    let loadedTitle  = lsGet<string>(keys.title, DEFAULT_TITLE);
    let loadedLogs   = lsGet<DailyLog[]>(keys.logs, []);

    // If signing into a brand-new account on this device, prepare guest progress as fallback
    const guestKeys = {
      habits: "tawazon_guest_habits",
      days:   "tawazon_guest_90day_completion_v6",
      start:  "tawazon_guest_90day_start_date",
      title:  "tawazon_guest_90day_challenge_title",
      logs:   "tawazon_guest_daily_logs",
    };
    const canMigrateGuest = userId !== "guest" && !accountHasLocal && hasAnyStoredKey(guestKeys);

    setHabitsRaw(loadedHabits);
    setDaysCompletedRaw(loadedDays);
    setChallengeStartDateRaw(loadedStart);
    setChallengeTitleRaw(loadedTitle);
    setDailyLogsRaw(loadedLogs);
    setIsDataReady(true);

    // 2. مزامنة من Firestore (خلفية، مع حماية cancelled من تداخل تبديل الحسابات)
    if (userId !== "guest" && db) {
      const docRef = doc(db, "users", userId);
      getDoc(docRef)
        .then((snap) => {
          if (cancelled) return;
          if (!snap.exists()) {
            if (canMigrateGuest) {
              loadedHabits = lsGet<Habit[]>(guestKeys.habits, loadedHabits);
              loadedDays   = lsGet<boolean[]>(guestKeys.days, loadedDays);
              loadedStart  = lsGet<string>(guestKeys.start, loadedStart);
              loadedTitle  = lsGet<string>(guestKeys.title, loadedTitle);
              loadedLogs   = lsGet<DailyLog[]>(guestKeys.logs, loadedLogs);

              setHabitsRaw(loadedHabits);
              setDaysCompletedRaw(loadedDays);
              setChallengeStartDateRaw(loadedStart);
              setChallengeTitleRaw(loadedTitle);
              setDailyLogsRaw(loadedLogs);

              lsSet(keys.habits, loadedHabits);
              lsSet(keys.days, loadedDays);
              lsSet(keys.start, loadedStart);
              lsSet(keys.title, loadedTitle);
              lsSet(keys.logs, loadedLogs);
            }
            setDoc(docRef, {
              habits: loadedHabits,
              daysCompleted: loadedDays,
              challengeStartDate: loadedStart,
              challengeTitle: loadedTitle,
              dailyLogs: loadedLogs,
              updatedAt: Date.now(),
            }).catch(() => {});
            return;
          }
          const d = snap.data();
          if (Array.isArray(d.habits)) { setHabitsRaw(d.habits); lsSet(keys.habits, d.habits); }
          if (Array.isArray(d.daysCompleted)) { setDaysCompletedRaw(d.daysCompleted); lsSet(keys.days, d.daysCompleted); }
          if (typeof d.challengeStartDate === "string") { setChallengeStartDateRaw(d.challengeStartDate); lsSet(keys.start, d.challengeStartDate); }
          if (typeof d.challengeTitle === "string") { setChallengeTitleRaw(d.challengeTitle); lsSet(keys.title, d.challengeTitle); }
          if (Array.isArray(d.dailyLogs)) { setDailyLogsRaw(d.dailyLogs); lsSet(keys.logs, d.dailyLogs); }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [userId, keys]);

  // ─── Helper: حفظ إلى LS + Firestore ─────────────────────────────────────────
  const persist = useCallback((field: string, lsKey: string, value: unknown) => {
    lsSet(lsKey, value);
    if (userId !== "guest" && db) {
      setDoc(doc(db, "users", userId), { [field]: value, updatedAt: Date.now() }, { merge: true }).catch(() => {});
    }
  }, [userId]);

  // ─── Setters مع Auto-Persist (memoized لمنع إعادة تشغيل effects بلا داعٍ) ───
  const setHabits = useCallback((value: Habit[] | ((prev: Habit[]) => Habit[])) => {
    setHabitsRaw((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      if (readyRef.current) persist("habits", keys.habits, next);
      return next;
    });
  }, [persist, keys.habits]);

  const setDaysCompleted = useCallback((value: boolean[] | ((prev: boolean[]) => boolean[])) => {
    setDaysCompletedRaw((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      if (next === prev) return prev;
      if (readyRef.current) persist("daysCompleted", keys.days, next);
      return next;
    });
  }, [persist, keys.days]);

  const setChallengeStartDate = useCallback((value: string) => {
    setChallengeStartDateRaw(value);
    if (readyRef.current) persist("challengeStartDate", keys.start, value);
  }, [persist, keys.start]);

  const setChallengeTitle = useCallback((value: string) => {
    setChallengeTitleRaw(value);
    if (readyRef.current) persist("challengeTitle", keys.title, value);
  }, [persist, keys.title]);

  const setDailyLogs = useCallback((value: DailyLog[] | ((prev: DailyLog[]) => DailyLog[])) => {
    setDailyLogsRaw((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      if (readyRef.current) persist("dailyLogs", keys.logs, next);
      return next;
    });
  }, [persist, keys.logs]);

  return {
    habits, setHabits,
    daysCompleted, setDaysCompleted,
    challengeStartDate, setChallengeStartDate,
    challengeTitle, setChallengeTitle,
    dailyLogs, setDailyLogs,
    isDataReady,
  };
}
