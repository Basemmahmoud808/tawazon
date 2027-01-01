import React, { useState } from "react";
import {
  BookOpen,
  Headphones,
  Mic,
  Target,
  Award,
  Flame,
  RefreshCw,
  Check,
  Compass,
  Sparkles,
  ArrowLeft,
} from "lucide-react";
import { TOTAL_QURAN_AYAHS, TOTAL_QURAN_SURAHS, getSurahByNumber } from "../data/surahs";
import type { DailyMemoPlan, MemorizedMap } from "../hooks/useQuranMemorization";

interface DueReviewItem {
  surahNumber: number;
  lastReviewed: string;
  nextReview: string;
  intervalDays: number;
  level: number;
}

interface MemorizationDashboardProps {
  userName: string;
  plan: DailyMemoPlan;
  memorizedAyahs: MemorizedMap;
  stats: {
    totalMemorizedAyahs: number;
    completedSurahsCount: number;
    inProgressSurahsCount: number;
    dueReviews: DueReviewItem[];
  };
  onOpenSurah: (surahNumber: number, mode?: "memorize" | "recite" | "test") => void;
  onRecordReview: (surahNumber: number, quality: "mastered" | "needs_practice") => void;
  onOpenPlan: () => void;
}

const QURAN_INSPIRATIONS = [
  {
    ayah: "وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ",
    surah: "سورة القمر - الآية 17",
  },
  {
    ayah: "إِنَّ الَّذِينَ يَتْلُونَ كِتَابَ اللَّهِ وَأَقَامُوا الصَّلَاةَ وَأَنفَقُوا مِمَّا رَزَقْنَاهُمْ سِرًّا وَعَلَانِيَةً يَرْجُونَ تِجَارَةً لَّن تَبُورَ",
    surah: "سورة فاطر - الآية 29",
  },
  {
    ayah: "بَلْ هُوَ آيَاتٌ بَيِّنَاتٌ فِي صُدُورِ الَّذِينَ أُوتُوا الْعِلْمَ",
    surah: "سورة العنكبوت - الآية 49",
  },
  {
    ayah: "الَّذِينَ آتَيْنَاهُمُ الْكِتَابَ يَتْلُونَهُ حَقَّ تِلَاوَتِهِ أُولَٰئِكَ يُؤْمِنُونَ بِهِ",
    surah: "سورة البقرة - الآية 121",
  },
  {
    ayah: "اقْرَأْ بِاسْمِ رَبِّكَ الَّذِي خَلَقَ",
    surah: "سورة العلق - الآية 1",
  },
];

const RECOMMENDED_START = [
  { number: 1, label: "سورة الفاتحة", desc: "7 آيات — أم الكتاب" },
  { number: 78, label: "سورة النبأ", desc: "40 آية — بداية جزء عمّ" },
  { number: 67, label: "سورة الملك", desc: "30 آية — المنجية" },
  { number: 18, label: "سورة الكهف", desc: "110 آيات — نور الجمعة" },
];

export const MemorizationDashboard: React.FC<MemorizationDashboardProps> = ({
  userName,
  plan,
  memorizedAyahs,
  stats,
  onOpenSurah,
  onRecordReview,
  onOpenPlan,
}) => {
  const [ayahIdx, setAyahIdx] = useState(0);
  const currentSurah = getSurahByNumber(plan.activeSurah);
  const currentSurahMemCount = (memorizedAyahs[currentSurah.number] || []).length;
  const currentSurahPct = Math.round((currentSurahMemCount / currentSurah.ayahCount) * 100);

  const dailyPct = Math.min(100, Math.round((plan.todayMemorizedCount / Math.max(1, plan.dailyTargetAyahs)) * 100));
  const totalQuranPct = ((stats.totalMemorizedAyahs / TOTAL_QURAN_AYAHS) * 100).toFixed(1);

  const currentInsp = QURAN_INSPIRATIONS[ayahIdx];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px", width: "100%" }}>
      {/* ── Hero Resume Memorization Card ── */}
      <div
        data-tour="hero-card"
        className="card"
        style={{
          background: "linear-gradient(135deg, #115B3D 0%, #0B3E29 100%)",
          color: "#FFFFFF",
          borderRadius: "22px",
          padding: "26px 24px",
          boxShadow: "0 12px 30px rgba(17, 91, 61, 0.22)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: "-40px",
            left: "-40px",
            width: "160px",
            height: "160px",
            borderRadius: "50%",
            backgroundColor: "rgba(255,255,255,0.06)",
            pointerEvents: "none",
          }}
        />
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "16px" }}>
          <div style={{ flex: "1 1 280px" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                fontWeight: "800",
                backgroundColor: "rgba(255,255,255,0.16)",
                padding: "5px 12px",
                borderRadius: "20px",
                marginBottom: "10px",
              }}
            >
              <BookOpen size={14} />
              <span>أهلاً بك{userName ? ` يا ${userName}` : ""} — رحلة حفظ القرآن</span>
            </span>
            <h2
              style={{
                fontFamily: "Thmanyah Serif Display, serif",
                fontSize: "28px",
                margin: "0 0 8px",
                color: "#FFFFFF",
              }}
            >
              سورة {currentSurah.name}
            </h2>
            <p style={{ fontSize: "14px", color: "rgba(255,255,255,0.86)", margin: 0 }}>
              تم حفظ {currentSurahMemCount} من {currentSurah.ayahCount} آية ({currentSurahPct}%) • {currentSurah.revelationType}
            </p>
          </div>

          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
            <button
              onClick={() => onOpenSurah(currentSurah.number, "memorize")}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "12px 20px",
                borderRadius: "14px",
                border: "none",
                backgroundColor: "#E2B34B",
                color: "#0D1A15",
                fontSize: "14px",
                fontWeight: "800",
                cursor: "pointer",
              }}
            >
              <Headphones size={18} />
              <span>متابعة الحفظ والاستماع</span>
            </button>
            <button
              onClick={() => onOpenSurah(currentSurah.number, "recite")}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "12px 18px",
                borderRadius: "14px",
                border: "1px solid rgba(255,255,255,0.35)",
                backgroundColor: "rgba(255,255,255,0.12)",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              <Mic size={18} />
              <span>التسميع الصوتي المباشر</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── 4 KPI Stat Cards ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: "14px",
        }}
      >
        <div style={statCardStyle}>
          <div style={statLabelStyle}>
            <Target size={15} color="var(--brand)" />
            <span>هدف اليوم</span>
          </div>
          <div style={statValueStyle}>
            {plan.todayMemorizedCount} <span style={{ fontSize: "14px", color: "var(--text-muted)" }}>/ {plan.dailyTargetAyahs} آيات</span>
          </div>
          <div style={progressTrackStyle}>
            <div style={{ ...progressFillStyle, width: `${dailyPct}%`, backgroundColor: "var(--brand)" }} />
          </div>
        </div>

        <div style={statCardStyle}>
          <div style={statLabelStyle}>
            <BookOpen size={15} color="var(--gold)" />
            <span>إجمالي الحفظ</span>
          </div>
          <div style={statValueStyle}>
            {stats.totalMemorizedAyahs} <span style={{ fontSize: "14px", color: "var(--text-muted)" }}>/ {TOTAL_QURAN_AYAHS}</span>
          </div>
          <div style={{ fontSize: "12px", color: "var(--gold)", fontWeight: "700" }}>
            {totalQuranPct}% من القرآن الكريم
          </div>
        </div>

        <div style={statCardStyle}>
          <div style={statLabelStyle}>
            <Award size={15} color="var(--brand)" />
            <span>السور المكتملة</span>
          </div>
          <div style={statValueStyle}>
            {stats.completedSurahsCount} <span style={{ fontSize: "14px", color: "var(--text-muted)" }}>/ {TOTAL_QURAN_SURAHS} سورة</span>
          </div>
          <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: "600" }}>
            {stats.inProgressSurahsCount} سورة قيد الحفظ
          </div>
        </div>

        <div style={statCardStyle}>
          <div style={statLabelStyle}>
            <Flame size={15} color="#D97706" />
            <span>سلسلة الالتزام</span>
          </div>
          <div style={statValueStyle}>
            {plan.streak} <span style={{ fontSize: "14px", color: "var(--text-muted)" }}>يوم</span>
          </div>
          <div style={{ fontSize: "12px", color: "var(--brand)", fontWeight: "600" }}>
            أحب الأعمال أدومها وإن قل
          </div>
        </div>
      </div>

      {/* ── Two-Column Grid: Due Reviews + Quick Start / Inspiration ── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
          gap: "16px",
        }}
      >
        {/* Review Queue */}
        <div
          className="card"
          style={{
            padding: "20px",
            borderRadius: "20px",
            backgroundColor: "var(--bg-card)",
            border: "1px solid var(--bg-accent)",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <h3 style={{ margin: 0, fontSize: "17px", color: "var(--brand)", fontWeight: "800", display: "flex", alignItems: "center", gap: "8px" }}>
              <RefreshCw size={17} />
              <span>مراجعة اليوم ({stats.dueReviews.length})</span>
            </h3>
            <button
              onClick={onOpenPlan}
              style={{
                background: "transparent",
                border: "none",
                color: "var(--brand)",
                fontSize: "12px",
                fontWeight: "700",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "4px",
              }}
            >
              <span>عرض خطة الحفظ</span>
              <ArrowLeft size={14} />
            </button>
          </div>

          {stats.dueReviews.length === 0 ? (
            <div style={{ padding: "18px 12px", textAlign: "center", color: "var(--text-muted)", fontSize: "14px" }}>
              لا توجد مراجعات متأخرة اليوم.
              <div style={{ fontSize: "12px", marginTop: "6px" }}>
                عند حفظ آيات جديدة، ستُجدول تلقائياً للمراجعة المتباعدة هنا (بعد يوم، 3 أيام، أسبوع...).
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {stats.dueReviews.slice(0, 5).map((item) => {
                const s = getSurahByNumber(item.surahNumber);
                return (
                  <div
                    key={item.surahNumber}
                    style={{
                      padding: "12px 14px",
                      borderRadius: "14px",
                      backgroundColor: "var(--bg-primary)",
                      border: "1px solid var(--bg-accent)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: "800", fontSize: "14px", color: "var(--text-main)" }}>
                        سورة {s.name}
                      </div>
                      <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                        المستوى {item.level} • آخر مراجعة: {item.lastReviewed}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        onClick={() => onOpenSurah(item.surahNumber, "recite")}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "6px 10px",
                          borderRadius: "10px",
                          border: "1px solid var(--brand)",
                          backgroundColor: "var(--brand-light)",
                          color: "var(--brand)",
                          fontSize: "12px",
                          fontWeight: "700",
                          cursor: "pointer",
                        }}
                      >
                        <Mic size={13} />
                        <span>تسميع</span>
                      </button>
                      <button
                        onClick={() => onRecordReview(item.surahNumber, "mastered")}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "6px 10px",
                          borderRadius: "10px",
                          border: "none",
                          backgroundColor: "var(--brand)",
                          color: "#fff",
                          fontSize: "12px",
                          fontWeight: "700",
                          cursor: "pointer",
                        }}
                      >
                        <Check size={13} />
                        <span>أُتقنت</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Recommended Surahs + Inspiration */}
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div
            className="card"
            style={{
              padding: "20px",
              borderRadius: "20px",
              backgroundColor: "var(--bg-card)",
              border: "1px solid var(--bg-accent)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <h3 style={{ margin: "0 0 12px", fontSize: "17px", color: "var(--brand)", fontWeight: "800", display: "flex", alignItems: "center", gap: "8px" }}>
              <Compass size={17} />
              <span>مسارات مقترحة للبدء</span>
            </h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {RECOMMENDED_START.map((rec) => (
                <button
                  key={rec.number}
                  onClick={() => onOpenSurah(rec.number, "memorize")}
                  style={{
                    padding: "12px",
                    borderRadius: "14px",
                    border: "1px solid var(--bg-accent)",
                    backgroundColor: "var(--bg-primary)",
                    textAlign: "right",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontWeight: "800", fontSize: "14px", color: "var(--brand)" }}>
                    {rec.label}
                  </div>
                  <div style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "3px" }}>
                    {rec.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div
            className="card"
            style={{
              padding: "20px",
              borderRadius: "20px",
              backgroundColor: "var(--gold-light)",
              border: "1px solid var(--gold-mid)",
              textAlign: "center",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
              <span style={{ fontSize: "12px", fontWeight: "800", color: "var(--gold)", display: "flex", alignItems: "center", gap: "6px" }}>
                <Sparkles size={14} />
                <span>آية في فضل القرآن</span>
              </span>
              <button
                onClick={() => setAyahIdx((i) => (i + 1) % QURAN_INSPIRATIONS.length)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  background: "transparent",
                  border: "1px solid var(--gold)",
                  borderRadius: "10px",
                  padding: "3px 10px",
                  fontSize: "11px",
                  color: "var(--gold)",
                  fontWeight: "700",
                  cursor: "pointer",
                }}
              >
                <RefreshCw size={12} />
                <span>آية أخرى</span>
              </button>
            </div>
            <p
              style={{
                fontFamily: "Thmanyah Serif Display, serif",
                fontSize: "18px",
                lineHeight: "1.9",
                color: "var(--text-main)",
                margin: "8px 0",
              }}
            >
              ﴿ {currentInsp.ayah} ﴾
            </p>
            <span style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: "700" }}>
              {currentInsp.surah}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const statCardStyle: React.CSSProperties = {
  padding: "18px",
  borderRadius: "18px",
  backgroundColor: "var(--bg-card)",
  border: "1px solid var(--bg-accent)",
  boxShadow: "var(--shadow-card)",
  display: "flex",
  flexDirection: "column",
  gap: "8px",
};

const statLabelStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "13px",
  fontWeight: "700",
  color: "var(--text-muted)",
};

const statValueStyle: React.CSSProperties = {
  fontSize: "24px",
  fontWeight: "800",
  color: "var(--text-main)",
};

const progressTrackStyle: React.CSSProperties = {
  width: "100%",
  height: "7px",
  borderRadius: "99px",
  backgroundColor: "var(--bg-accent)",
  overflow: "hidden",
};

const progressFillStyle: React.CSSProperties = {
  height: "100%",
  borderRadius: "99px",
  transition: "width 0.3s ease",
};
