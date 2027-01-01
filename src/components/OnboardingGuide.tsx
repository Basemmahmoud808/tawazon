import React, { useState, useEffect } from "react";
import {
  BookOpen,
  Mic,
  RotateCcw,
  HeartHandshake,
  ChevronRight,
  ChevronLeft,
  X,
} from "lucide-react";

interface OnboardingGuideProps {
  isOpen: boolean;
  onClose: () => void;
  onStartReciting: () => void;
}

const STEPS = [
  {
    title: "أهلاً بك في توازن",
    desc: "رفيقك الذكي لحفظ القرآن الكريم والتلاوة والمراجعة في مكان واحد — مجاني بالكامل، يعمل على الهاتف والكمبيوتر، وبدون إعلانات.",
    badge: "الخطوة 1 من 4",
    accentBg: "var(--brand-light)",
    accentColor: "var(--brand)",
    Icon: BookOpen,
  },
  {
    title: "الحفظ والتسميع الصوتي المباشر",
    desc: "اختر أي سورة واستمع لها بصوت 19 قارئاً، ثم افتح «التسميع الصوتي المباشر» واقرأ بصوتك. لن تظهر الكلمة إلا عند نطقها الصحيح، وعند الخطأ أعد قراءتها فتُصحَّح فوراً.",
    badge: "الخطوة 2 من 4",
    accentBg: "rgba(34, 197, 94, 0.14)",
    accentColor: "#15803D",
    Icon: Mic,
  },
  {
    title: "المراجعة الذكية وحساب التقدم تلقائياً",
    desc: "يحسب الموقع تلقائياً كم آية حفظت وسمّعت وراجعت، ويذكّرك بمواعيد المراجعة المتباعدة. كما يمكنك القراءة من مصحف المدينة المنورة وسؤال المساعد الذكي الموثق.",
    badge: "الخطوة 3 من 4",
    accentBg: "var(--gold-light)",
    accentColor: "var(--gold)",
    Icon: RotateCcw,
  },
  {
    title: "دعاء بدء الحفظ والانطلاق",
    desc: "«اللهم افتح لي أبواب حكمتك، وانشر عليّ رحمتك، وذكّرني ما نسيت يا ذا الجلال والإكرام» — ابدأ رحلتك الآن بثبات وإتقان.",
    badge: "الخطوة 4 من 4",
    accentBg: "var(--brand-light)",
    accentColor: "var(--brand)",
    Icon: HeartHandshake,
  },
] as const;

export const OnboardingGuide: React.FC<OnboardingGuideProps> = ({
  isOpen,
  onClose,
  onStartReciting,
}) => {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (isOpen) setStep(0);
  }, [isOpen]);

  if (!isOpen) return null;

  const current = STEPS[step];
  const Icon = current.Icon;
  const isLast = step === STEPS.length - 1;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0, 0, 0, 0.62)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
        padding: "16px",
        direction: "rtl",
      }}
    >
      <div
        style={{
          position: "relative",
          backgroundColor: "var(--bg-card)",
          borderRadius: "24px",
          padding: "28px 24px 22px",
          maxWidth: "460px",
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
          boxShadow: "0 20px 44px rgba(0, 0, 0, 0.22)",
          border: "1.5px solid var(--bg-accent)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        {/* Top Skip / Close button */}
        <button
          type="button"
          onClick={onClose}
          style={{
            position: "absolute",
            top: "14px",
            left: "14px",
            display: "flex",
            alignItems: "center",
            gap: "4px",
            padding: "6px 10px",
            borderRadius: "999px",
            border: "1px solid var(--bg-accent)",
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-muted)",
            fontSize: "12px",
            fontWeight: "700",
            cursor: "pointer",
          }}
          title="تخطي الدليل"
        >
          <span>تخطي</span>
          <X size={14} />
        </button>

        {/* Step Badge */}
        <span
          style={{
            padding: "4px 12px",
            borderRadius: "999px",
            backgroundColor: "var(--bg-primary)",
            border: "1px solid var(--bg-accent)",
            color: "var(--text-muted)",
            fontSize: "11px",
            fontWeight: "800",
            marginBottom: "14px",
          }}
        >
          {current.badge}
        </span>

        {/* Icon */}
        <div
          style={{
            width: "68px",
            height: "68px",
            borderRadius: "20px",
            backgroundColor: current.accentBg,
            color: current.accentColor,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "14px",
          }}
        >
          <Icon size={34} />
        </div>

        {/* Title */}
        <h3
          style={{
            margin: "0 0 10px",
            color: "var(--brand)",
            fontSize: "20px",
            fontWeight: "900",
            fontFamily: "Thmanyah Serif Display, serif",
          }}
        >
          {current.title}
        </h3>

        {/* Description */}
        <p
          style={{
            margin: "0 0 22px",
            fontSize: "14px",
            lineHeight: "1.85",
            color: "var(--text-main)",
          }}
        >
          {current.desc}
        </p>

        {/* Action Buttons */}
        {isLast ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", width: "100%" }}>
            <button
              type="button"
              onClick={onStartReciting}
              style={{
                width: "100%",
                padding: "13px 18px",
                borderRadius: "14px",
                backgroundColor: "var(--brand)",
                color: "#FFFFFF",
                border: "none",
                fontSize: "14px",
                fontWeight: "900",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                boxShadow: "0 6px 16px rgba(17, 91, 61, 0.25)",
              }}
            >
              <Mic size={18} />
              <span>ابدأ التسميع الآن</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                width: "100%",
                padding: "11px 18px",
                borderRadius: "14px",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                border: "1px solid var(--bg-accent)",
                fontSize: "13px",
                fontWeight: "800",
                cursor: "pointer",
              }}
            >
              تصفح الرئيسية
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: "10px", width: "100%" }}>
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0}
              style={{
                flex: 1,
                padding: "12px 14px",
                borderRadius: "14px",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                border: "1px solid var(--bg-accent)",
                fontSize: "13px",
                fontWeight: "800",
                cursor: step === 0 ? "default" : "pointer",
                opacity: step === 0 ? 0.45 : 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
              }}
            >
              <ChevronRight size={16} />
              <span>السابق</span>
            </button>
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              style={{
                flex: 1.6,
                padding: "12px 16px",
                borderRadius: "14px",
                backgroundColor: "var(--brand)",
                color: "#FFFFFF",
                border: "none",
                fontSize: "14px",
                fontWeight: "900",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                boxShadow: "0 4px 12px rgba(17, 91, 61, 0.22)",
              }}
            >
              <span>التالي</span>
              <ChevronLeft size={16} />
            </button>
          </div>
        )}

        {/* Progress Pills */}
        <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "18px" }}>
          {STEPS.map((s, idx) => (
            <button
              key={s.title}
              type="button"
              onClick={() => setStep(idx)}
              aria-label={`الانتقال إلى ${s.badge}`}
              style={{
                width: idx === step ? "24px" : "8px",
                height: "8px",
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
      </div>
    </div>
  );
};
