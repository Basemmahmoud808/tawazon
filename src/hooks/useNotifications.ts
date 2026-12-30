import { useEffect } from "react";
import { useLocalStorage } from "./useLocalStorage";

const BOOK_ICON_SVG =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='%23115B3D'/><path d='M28 30h18c5 0 9 3 9 8v34c-3-3-7-4-11-4H28V30zm44 0H54c-5 0-9 3-9 8v34c3-3 7-4 11-4h16V30z' fill='none' stroke='%23FFFFFF' stroke-width='6' stroke-linejoin='round'/></svg>";

function showNotification(title: string, body: string, tag?: string): void {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg && typeof reg.showNotification === "function") {
          return reg.showNotification(title, { body, tag, icon: BOOK_ICON_SVG });
        }
        new Notification(title, { body, tag, icon: BOOK_ICON_SVG });
      })
      .catch(() => {
        try {
          new Notification(title, { body, tag, icon: BOOK_ICON_SVG });
        } catch {}
      });
  } else {
    try {
      new Notification(title, { body, tag, icon: BOOK_ICON_SVG });
    } catch {}
  }
}

function getTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function getYesterdayISO(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function useNotifications(
  isLoggedIn: boolean,
  completedCount: number,
  totalCount: number,
  lastActiveDate = "",
  reminderTime = "18:00"
) {
  const [enabled, setEnabled] = useLocalStorage<boolean>("tawazon_notifications_enabled", false);
  const [notifiedToday, setNotifiedToday] = useLocalStorage<string>("tawazon_last_notified_date", "");

  const toggle = async (): Promise<void> => {
    if (!("Notification" in window)) {
      alert("متصفحك لا يدعم نظام التنبيهات.");
      return;
    }
    if (enabled) {
      setEnabled(false);
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      setEnabled(true);
      showNotification(
        "تم تفعيل التنبيهات بنجاح",
        "سنقوم بتذكيرك بوردك اليومي من القرآن الكريم إذا لم تدخل أو تكمل حفظك."
      );
    } else {
      alert("يرجى إعطاء صلاحية التنبيهات من إعدادات المتصفح لتفعيل هذه الميزة.");
    }
  };

  // Missed-day reminder when user returns after missing a day
  useEffect(() => {
    if (!enabled || !isLoggedIn || !lastActiveDate) return;
    const today = getTodayISO();
    const yesterday = getYesterdayISO();
    if (lastActiveDate !== today && lastActiveDate !== yesterday) {
      const key = `tawazon_missed_notified_${today}`;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, "true");
        showNotification(
          "نفتقدك في توازن — وردك القرآني ينتظرك",
          "مرّ يوم لم تسجل فيه حفظاً جديداً. خصص دقائق الآن لوردك ومراجعة ما حفظته.",
          "tawazon-missed-day"
        );
      }
    }
  }, [enabled, isLoggedIn, lastActiveDate]);

  // Scheduled daily reminder at user's chosen reminderTime + Athkar reminders
  useEffect(() => {
    if (!enabled) return;
    const interval = setInterval(() => {
      const now = new Date();
      const h = now.getHours();
      const m = now.getMinutes();
      const hhmm = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      const today = getTodayISO();

      if (hhmm === reminderTime && completedCount < totalCount) {
        const key = `tawazon_wird_reminder_${today}`;
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, "true");
          showNotification(
            "موعد وردك اليومي للقرآن الكريم",
            `تبقى لك ${Math.max(1, totalCount - completedCount)} آيات لإتمام هدفك اليومي في توازن.`,
            "tawazon-daily-wird"
          );
        }
      }

      if (h === 5 && m === 30) {
        const key = `notified_athkar_morning_${today}`;
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, "true");
          showNotification("موعد أذكار الصباح", "ابدأ يومك بنور الذكر والطمأنينة.");
        }
      }

      if (h === 17 && m === 0) {
        const key = `notified_athkar_evening_${today}`;
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, "true");
          showNotification("موعد أذكار المساء", "حصّن نفسك بأذكار المساء قبل مغيب الشمس.");
        }
      }
    }, 60_000);

    return () => clearInterval(interval);
  }, [enabled, reminderTime, completedCount, totalCount]);

  // Goal completed celebration notification
  useEffect(() => {
    if (!enabled || !isLoggedIn || totalCount === 0) return;
    const today = getTodayISO();
    if (completedCount >= totalCount && notifiedToday !== today) {
      showNotification(
        "ما شاء الله! أتممت وردك اليومي",
        "بارك الله في وقتك وحفظك. حافظ على هذا الالتزام المبارك.",
        "tawazon-complete"
      );
      setNotifiedToday(today);
    }
  }, [enabled, completedCount, totalCount, isLoggedIn, notifiedToday, setNotifiedToday]);

  return { notificationsEnabled: enabled, toggleNotifications: toggle };
}
