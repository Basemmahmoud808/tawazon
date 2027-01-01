import React, { useState, useEffect, useCallback } from "react";
import { ChevronRight, ChevronLeft, X, Mic } from "lucide-react";

interface OnboardingGuideProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchTab: (tab: "home" | "memorizer") => void;
  onSwitchMemorizerMode?: (mode: "memorize" | "recite") => void;
  onStartReciting: () => void;
}

interface TourStep {
  target: string;
  tab: "home" | "memorizer";
  memorizerMode?: "memorize" | "recite";
  title: string;
  desc: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const STEPS: TourStep[] = [
  {
    target: "nav-tabs",
    tab: "home",
    title: "شريط التنقل الرئيسي",
    desc: "من هنا تتنقل بسهولة بين الرئيسية، التحفيظ والتسميع، مصحف المدينة المنورة، خطة الحفظ، مواقيت الصلاة، والأذكار.",
  },
  {
    target: "auth-bar",
    tab: "home",
    title: "حسابك وإعدادات الموقع",
    desc: "سجّل دخولك لحفظ تقدمك سحابياً ومزامنته على كل أجهزتك، وتحكم في الإشعارات، الوضع الليلي، أو أعد فتح هذا الدليل من علامة الاستفهام.",
  },
  {
    target: "hero-card",
    tab: "home",
    title: "سورتك الحالية ونسبة الإنجاز",
    desc: "تعرض السورة التي تحفظها حالياً ونسبة تقدمك فيها، مع أزرار مباشرة للاستماع والتكرار أو الدخول فوراً للتسميع الصوتي المباشر.",
  },
  {
    target: "reciter-select",
    tab: "memorizer",
    memorizerMode: "memorize",
    title: "اختيار القارئ",
    desc: "اختر صوت شيخك المفضل من بين 19 قارئاً من كبار القراء للاستماع وضبط النطق والتجويد.",
  },
  {
    target: "memorizer-modes",
    tab: "memorizer",
    memorizerMode: "memorize",
    title: "أوضاع التحفيظ والمراجعة الأربعة",
    desc: "استمع للآيات، سمّع بالصوت كلمة بكلمة مع كشف الأخطاء بدقة، اختبر حفظك، وراجع محفوظك ليُحسب تقدمك تلقائياً.",
  },
  {
    target: "repeat-settings",
    tab: "memorizer",
    memorizerMode: "memorize",
    title: "إعدادات التكرار والنطاق وسرعة النطق",
    desc: "حدد نطاق الآيات (من آية إلى آية)، عدد مرات تكرار كل آية أو المقطع، وسرعة النطق والتلاوة التي تناسبك.",
  },
  {
    target: "assistant-fab",
    tab: "memorizer",
    memorizerMode: "memorize",
    title: "المساعد الذكي الموثق",
    desc: "زر عائم يمكنك سحبه لأي مكان في الشاشة؛ اسأله في أي وقت عن تفسير آية، متشابهات السورة، أو حساب تقدمك.",
  },
];

const SPOTLIGHT_PAD = 6;

export const OnboardingGuide: React.FC<OnboardingGuideProps> = ({
  isOpen,
  onClose,
  onSwitchTab,
  onSwitchMemorizerMode,
  onStartReciting,
}) => {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStep(0);
    } else {
      setRect(null);
    }
  }, [isOpen]);

  const measureTarget = useCallback(
    (allowScroll: boolean) => {
      if (!isOpen) return;
      const current = STEPS[step];
      const el = document.querySelector(`[data-tour="${current.target}"]`) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }

      if (allowScroll) {
        const computedPos = window.getComputedStyle(el).position;
        if (computedPos !== "fixed") {
          const r0 = el.getBoundingClientRect();
          const desiredTop = 20;
          const targetY = Math.max(0, window.scrollY + r0.top - desiredTop);
          window.scrollTo({ top: targetY, behavior: "smooth" });
        }
      }

      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) {
        setRect(null);
        return;
      }

      const top = Math.max(4, r.top - SPOTLIGHT_PAD);
      const left = Math.max(4, r.left - SPOTLIGHT_PAD);
      const width = Math.min(window.innerWidth - left - 4, r.width + SPOTLIGHT_PAD * 2);
      const height = Math.min(window.innerHeight - top - 4, r.height + SPOTLIGHT_PAD * 2);

      setRect({ top, left, width, height });
    },
    [isOpen, step]
  );

  useEffect(() => {
    if (!isOpen) return;
    const current = STEPS[step];
    onSwitchTab(current.tab);
    if (current.memorizerMode) {
      onSwitchMemorizerMode?.(current.memorizerMode);
    }

    const t1 = setTimeout(() => measureTarget(true), 140);
    const t2 = setTimeout(() => measureTarget(false), 420);

    const handleReposition = () => measureTarget(false);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [isOpen, step, onSwitchTab, onSwitchMemorizerMode, measureTarget]);

  if (!isOpen) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  // Compute responsive tooltip position anchored near the spotlight rect
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const cardWidth = Math.min(350, vw - 24);

  const tooltipStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 10000,
    width: `${cardWidth}px`,
    backgroundColor: "var(--bg-card)",
    borderRadius: "16px",
    padding: "14px 15px 13px",
    boxShadow: "0 18px 42px rgba(0, 0, 0, 0.28)",
    border: "1.5px solid var(--brand)",
    direction: "rtl",
    textAlign: "right",
    transition: "top 0.25s ease, bottom 0.25s ease, left 0.25s ease",
  };

  if (rect) {
    const targetCenterX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(
      12,
      Math.min(vw - cardWidth - 12, targetCenterX - cardWidth / 2)
    );
    tooltipStyle.left = `${clampedLeft}px`;

    const spaceBelow = vh - (rect.top + rect.height);
    const spaceAbove = rect.top;
    if (spaceBelow >= 195) {
      tooltipStyle.top = `${rect.top + rect.height + 10}px`;
    } else if (spaceAbove >= 195) {
      tooltipStyle.bottom = `${vh - rect.top + 10}px`;
    } else if (rect.top < vh * 0.45) {
      tooltipStyle.bottom = "12px";
    } else {
      tooltipStyle.top = "12px";
    }
  } else {
    tooltipStyle.left = `${Math.max(12, (vw - cardWidth) / 2)}px`;
    tooltipStyle.bottom = "16px";
  }

  return (
    <>
      {/* Backdrop click blocker */}
      <div
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 9998,
          backgroundColor: rect ? "transparent" : "rgba(0, 0, 0, 0.58)",
        }}
      />

      {/* Live Spotlight Cutout */}
      {rect && (
        <div
          style={{
            position: "fixed",
            top: `${rect.top}px`,
            left: `${rect.left}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            zIndex: 9999,
            pointerEvents: "none",
            borderRadius: "16px",
            border: "2.5px solid #22C55E",
            boxShadow:
              "0 0 0 9999px rgba(0, 0, 0, 0.58), 0 0 24px rgba(34, 197, 94, 0.45)",
            transition: "all 0.25s ease",
          }}
        />
      )}

      {/* Floating Tooltip Card */}
      <div style={tooltipStyle}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "10px",
          }}
        >
          <span
            style={{
              padding: "3px 10px",
              borderRadius: "999px",
              backgroundColor: "var(--brand-light)",
              color: "var(--brand)",
              fontSize: "11px",
              fontWeight: "800",
            }}
          >
            {step + 1} / {STEPS.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "4px",
              padding: "4px 9px",
              borderRadius: "999px",
              border: "1px solid var(--bg-accent)",
              backgroundColor: "var(--bg-primary)",
              color: "var(--text-muted)",
              fontSize: "11px",
              fontWeight: "700",
              cursor: "pointer",
            }}
            title="تخطي الجولة"
          >
            <span>تخطي</span>
            <X size={13} />
          </button>
        </div>

        <h4
          style={{
            margin: "0 0 6px",
            color: "var(--brand)",
            fontSize: "16px",
            fontWeight: "900",
            fontFamily: "Thmanyah Serif Display, serif",
          }}
        >
          {current.title}
        </h4>

        <p
          style={{
            margin: "0 0 10px",
            fontSize: "12.5px",
            lineHeight: "1.65",
            color: "var(--text-main)",
          }}
        >
          {current.desc}
        </p>

        {/* Progress Pills */}
        <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
          {STEPS.map((s, idx) => (
            <button
              key={s.target}
              type="button"
              onClick={() => setStep(idx)}
              aria-label={`الخطوة ${idx + 1}: ${s.title}`}
              style={{
                width: idx === step ? "22px" : "8px",
                height: "7px",
                borderRadius: "999px",
                border: "none",
                padding: 0,
                cursor: "pointer",
                backgroundColor: idx === step ? "var(--brand)" : "var(--bg-accent)",
                transition: "all 0.2s ease",
              }}
            />
          ))}
        </div>

        {isLast ? (
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={onStartReciting}
              style={{
                flex: 1.5,
                padding: "10px 12px",
                borderRadius: "12px",
                backgroundColor: "var(--brand)",
                color: "#FFFFFF",
                border: "none",
                fontSize: "13px",
                fontWeight: "800",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
              }}
            >
              <Mic size={15} />
              <span>ابدأ التسميع الآن</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                flex: 1,
                padding: "10px 12px",
                borderRadius: "12px",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                border: "1px solid var(--bg-accent)",
                fontSize: "12px",
                fontWeight: "800",
                cursor: "pointer",
              }}
            >
              إنهاء الجولة
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              style={{
                flex: 1,
                padding: "9px 10px",
                borderRadius: "12px",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                border: "1px solid var(--bg-accent)",
                fontSize: "12px",
                fontWeight: "800",
                cursor: step === 0 ? "default" : "pointer",
                opacity: step === 0 ? 0.45 : 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "4px",
              }}
            >
              <ChevronRight size={15} />
              <span>السابق</span>
            </button>
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              style={{
                flex: 1.5,
                padding: "9px 12px",
                borderRadius: "12px",
                backgroundColor: "var(--brand)",
                color: "#FFFFFF",
                border: "none",
                fontSize: "13px",
                fontWeight: "800",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "4px",
              }}
            >
              <span>التالي</span>
              <ChevronLeft size={15} />
            </button>
          </div>
        )}
      </div>
    </>
  );
};
