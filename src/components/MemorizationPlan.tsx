import React, { useState, useMemo } from "react";
import { Calendar, Clock, Search, X, Check, Circle, Mic, Headphones, Bell, Sliders } from "lucide-react";
import { SURAHS, RECITERS, TOTAL_QURAN_AYAHS } from "../data/surahs";
import type { DailyMemoPlan, MemorizedMap, ReviewScheduleMap } from "../hooks/useQuranMemorization";

interface MemorizationPlanProps {
  plan: DailyMemoPlan;
  memorizedAyahs: MemorizedMap;
  reviewSchedule: ReviewScheduleMap;
  totalMemorizedAyahs: number;
  onSetDailyTarget: (target: number) => void;
  onChangeReciter: (reciterId: string) => void;
  onUpdateCustomPlan: (patch: Partial<DailyMemoPlan>) => void;
  onOpenSurah: (surahNumber: number, mode?: "memorize" | "recite" | "test") => void;
  onMarkSurah: (surahNumber: number, memorized: boolean) => void;
}

type StatusFilter = "all" | "memorized" | "in_progress" | "not_started";

const WEEK_DAYS = [
  { id: 6, label: "السبت" },
  { id: 0, label: "الأحد" },
  { id: 1, label: "الإثنين" },
  { id: 2, label: "الثلاثاء" },
  { id: 3, label: "الأربعاء" },
  { id: 4, label: "الخميس" },
  { id: 5, label: "الجمعة" },
];

export const MemorizationPlan: React.FC<MemorizationPlanProps> = ({
  plan,
  memorizedAyahs,
  reviewSchedule,
  totalMemorizedAyahs,
  onSetDailyTarget,
  onChangeReciter,
  onUpdateCustomPlan,
  onOpenSurah,
  onMarkSurah,
}) => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [juzFilter, setJuzFilter] = useState<number | "all">("all");
  const [customTargetInput, setCustomTargetInput] = useState(String(plan.dailyTargetAyahs));

  // Calculate remaining ayahs based on user's chosen direction / custom surahs
  const scopeStats = useMemo(() => {
    if (plan.direction === "custom" && plan.customSurahs.length > 0) {
      let scopeTotal = 0;
      let scopeMem = 0;
      for (const sNum of plan.customSurahs) {
        const s = SURAHS.find((item) => item.number === sNum);
        if (s) {
          scopeTotal += s.ayahCount;
          scopeMem += (memorizedAyahs[s.number] || []).length;
        }
      }
      return { total: scopeTotal, memorized: scopeMem, remaining: Math.max(0, scopeTotal - scopeMem) };
    }
    return {
      total: TOTAL_QURAN_AYAHS,
      memorized: totalMemorizedAyahs,
      remaining: Math.max(0, TOTAL_QURAN_AYAHS - totalMemorizedAyahs),
    };
  }, [plan.direction, plan.customSurahs, memorizedAyahs, totalMemorizedAyahs]);

  const activeDaysPerWeek = Math.max(1, plan.studyDays?.length || 7);
  const estimatedStudyDays = Math.ceil(scopeStats.remaining / Math.max(1, plan.dailyTargetAyahs));
  const estimatedCalendarDays = Math.ceil((estimatedStudyDays / activeDaysPerWeek) * 7);

  const filteredSurahs = useMemo(() => {
    const q = search.trim();
    const base = SURAHS.filter((s) => {
      if (q && !s.name.includes(q) && s.number.toString() !== q) return false;
      if (juzFilter !== "all" && s.juz !== juzFilter) return false;
      if (plan.direction === "custom" && plan.customSurahs.length > 0 && !plan.customSurahs.includes(s.number)) {
        return false;
      }

      const memCount = (memorizedAyahs[s.number] || []).length;
      if (statusFilter === "memorized" && memCount < s.ayahCount) return false;
      if (statusFilter === "in_progress" && (memCount === 0 || memCount >= s.ayahCount)) return false;
      if (statusFilter === "not_started" && memCount > 0) return false;

      return true;
    });
    return plan.direction === "juz_amma_up" ? [...base].reverse() : base;
  }, [search, statusFilter, juzFilter, memorizedAyahs, plan.direction, plan.customSurahs]);

  const juzStats = useMemo(() => {
    return Array.from({ length: 30 }, (_, idx) => {
      const juzNum = idx + 1;
      const surahsInJuz = SURAHS.filter((s) => s.juz === juzNum);
      let total = 0;
      let mem = 0;
      for (const s of surahsInJuz) {
        total += s.ayahCount;
        mem += (memorizedAyahs[s.number] || []).length;
      }
      const pct = total > 0 ? Math.round((mem / total) * 100) : 0;
      return { juzNum, pct };
    });
  }, [memorizedAyahs]);

  const toggleStudyDay = (dayId: number) => {
    const current = plan.studyDays || [0, 1, 2, 3, 4, 5, 6];
    if (current.includes(dayId)) {
      if (current.length <= 1) return; // Keep at least 1 day
      onUpdateCustomPlan({ studyDays: current.filter((d) => d !== dayId) });
    } else {
      onUpdateCustomPlan({ studyDays: [...current, dayId] });
    }
  };

  const toggleCustomSurah = (surahNum: number) => {
    const current = plan.customSurahs || [];
    if (current.includes(surahNum)) {
      onUpdateCustomPlan({ customSurahs: current.filter((n) => n !== surahNum) });
    } else {
      onUpdateCustomPlan({ customSurahs: [...current, surahNum].sort((a, b) => a - b) });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px", width: "100%" }}>
      {/* ── Custom Plan Builder Card ── */}
      <div
        className="card"
        style={{
          padding: "22px",
          borderRadius: "20px",
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--bg-accent)",
          boxShadow: "var(--shadow-card)",
          display: "flex",
          flexDirection: "column",
          gap: "18px",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <h2 style={{ margin: 0, fontSize: "20px", color: "var(--brand)", fontFamily: "Thmanyah Serif Display, serif", display: "flex", alignItems: "center", gap: "8px" }}>
            <Sliders size={20} />
            <span>صمّم خطة الحفظ الخاصة بك</span>
          </h2>
          <input
            type="text"
            value={plan.planName || ""}
            onChange={(e) => onUpdateCustomPlan({ planName: e.target.value })}
            placeholder="اسم خطتك (مثال: حفظ جزء عمّ في شهر)"
            style={{
              flex: "1 1 240px",
              maxWidth: "340px",
              padding: "8px 14px",
              borderRadius: "12px",
              border: "1px solid var(--bg-accent)",
              backgroundColor: "var(--bg-primary)",
              color: "var(--text-main)",
              fontSize: "13px",
              fontWeight: "700",
            }}
          />
        </div>

        {/* Daily Target + Custom Input + Reciter */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "16px" }}>
          <div>
            <div style={fieldLabelStyle}>الورد اليومي للحفظ الجديد (أي عدد تريده):</div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              {[3, 5, 10, 15, 20].map((target) => (
                <button
                  key={target}
                  onClick={() => {
                    onSetDailyTarget(target);
                    setCustomTargetInput(String(target));
                  }}
                  style={choiceBtnStyle(plan.dailyTargetAyahs === target)}
                >
                  {target} آيات
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={200}
                value={customTargetInput}
                onChange={(e) => {
                  setCustomTargetInput(e.target.value);
                  const val = Number(e.target.value);
                  if (val >= 1 && val <= 200) onSetDailyTarget(val);
                }}
                style={{
                  width: "70px",
                  padding: "7px 8px",
                  borderRadius: "10px",
                  border: "1px solid var(--brand)",
                  backgroundColor: "var(--bg-primary)",
                  color: "var(--text-main)",
                  fontSize: "13px",
                  fontWeight: "700",
                  textAlign: "center",
                }}
                title="اكتب أي عدد آيات يومياً"
              />
            </div>
          </div>

          <div>
            <div style={fieldLabelStyle}>القارئ المفضل للتكرار:</div>
            <select
              value={plan.reciterId}
              onChange={(e) => onChangeReciter(e.target.value)}
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "12px",
                border: "1px solid var(--bg-accent)",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                fontSize: "13px",
                fontWeight: "700",
              }}
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.style})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Direction + Study Days + Reminder Time */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "16px" }}>
          <div>
            <div style={fieldLabelStyle}>مسار وترتيب الحفظ:</div>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {[
                { id: "juz_amma_up", label: "من الناس إلى الفاتحة" },
                { id: "baqarah_down", label: "من الفاتحة إلى الناس" },
                { id: "custom", label: "سور أختارها بنفسي" },
              ].map((dir) => (
                <button
                  key={dir.id}
                  onClick={() => onUpdateCustomPlan({ direction: dir.id as DailyMemoPlan["direction"] })}
                  style={choiceBtnStyle(plan.direction === dir.id)}
                >
                  {dir.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={fieldLabelStyle}>أيام الحفظ الأسبوعية:</div>
            <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
              {WEEK_DAYS.map((d) => {
                const active = (plan.studyDays || [0, 1, 2, 3, 4, 5, 6]).includes(d.id);
                return (
                  <button
                    key={d.id}
                    onClick={() => toggleStudyDay(d.id)}
                    style={choiceBtnStyle(active)}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={fieldLabelStyle}>
              <Bell size={14} style={{ verticalAlign: "middle", marginLeft: "4px" }} />
              <span>ساعة التذكير اليومي (عند عدم الدخول):</span>
            </div>
            <input
              type="time"
              value={plan.reminderTime || "18:00"}
              onChange={(e) => onUpdateCustomPlan({ reminderTime: e.target.value })}
              style={{
                padding: "8px 12px",
                borderRadius: "10px",
                border: "1px solid var(--bg-accent)",
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-main)",
                fontSize: "13px",
                fontWeight: "700",
              }}
            />
          </div>
        </div>

        {/* Custom Surahs Selector if direction === "custom" */}
        {plan.direction === "custom" && (
          <div style={{ padding: "14px", borderRadius: "14px", backgroundColor: "var(--bg-primary)", border: "1px solid var(--bg-accent)" }}>
            <div style={{ fontSize: "13px", fontWeight: "800", color: "var(--brand)", marginBottom: "10px" }}>
              اختر السور لخطتك الخاصة ({plan.customSurahs.length} سورة مختارة):
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", maxHeight: "170px", overflowY: "auto" }}>
              {SURAHS.map((s) => {
                const selected = plan.customSurahs.includes(s.number);
                return (
                  <button
                    key={s.number}
                    onClick={() => toggleCustomSurah(s.number)}
                    style={choiceBtnStyle(selected)}
                  >
                    {s.number}. {s.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div
          style={{
            padding: "12px 16px",
            borderRadius: "14px",
            backgroundColor: "var(--brand-xlight)",
            border: "1px solid var(--brand-light)",
            fontSize: "13px",
            color: "var(--brand)",
            fontWeight: "700",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <Clock size={16} />
          <span>
            بمعدل {plan.dailyTargetAyahs} آيات في {activeDaysPerWeek} أيام أسبوعياً: المتبقي في خطتك {scopeStats.remaining} آية (المدة التقديرية: {estimatedCalendarDays} يوماً).
          </span>
        </div>
      </div>

      {/* ── 30 Juz Progress Grid ── */}
      <div
        className="card"
        style={{
          padding: "20px",
          borderRadius: "20px",
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--bg-accent)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "16px", color: "var(--text-main)", fontWeight: "800" }}>
            خريطة الأجزاء (30 جزءاً)
          </h3>
          {juzFilter !== "all" && (
            <button
              onClick={() => setJuzFilter("all")}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "4px",
                background: "transparent",
                border: "none",
                color: "var(--brand)",
                fontSize: "12px",
                fontWeight: "700",
                cursor: "pointer",
              }}
            >
              <span>إظهار كل الأجزاء</span>
              <X size={14} />
            </button>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(76px, 1fr))", gap: "8px" }}>
          {juzStats.map((j) => {
            const selected = juzFilter === j.juzNum;
            return (
              <button
                key={j.juzNum}
                onClick={() => setJuzFilter(selected ? "all" : j.juzNum)}
                style={{
                  padding: "8px 6px",
                  borderRadius: "12px",
                  border: selected ? "2px solid var(--brand)" : "1px solid var(--bg-accent)",
                  backgroundColor:
                    j.pct === 100
                      ? "var(--brand)"
                      : j.pct > 0
                      ? "var(--brand-light)"
                      : "var(--bg-primary)",
                  color: j.pct === 100 ? "#fff" : "var(--text-main)",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "2px",
                }}
              >
                <span style={{ fontSize: "12px", fontWeight: "800" }}>ج {j.juzNum}</span>
                <span style={{ fontSize: "11px", opacity: 0.85 }}>{j.pct}%</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Surahs Directory ── */}
      <div
        className="card"
        style={{
          padding: "20px",
          borderRadius: "20px",
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--bg-accent)",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <div style={{ position: "relative", flex: "1 1 220px" }}>
            <Search size={16} style={{ position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث عن سورة..."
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

          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {[
              { id: "all", label: "الكل" },
              { id: "memorized", label: "المحفوظة" },
              { id: "in_progress", label: "قيد الحفظ" },
              { id: "not_started", label: "لم تبدأ" },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id as StatusFilter)}
                style={choiceBtnStyle(statusFilter === f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "12px" }}>
          {filteredSurahs.map((s) => {
            const memCount = (memorizedAyahs[s.number] || []).length;
            const pct = Math.round((memCount / s.ayahCount) * 100);
            const rev = reviewSchedule[s.number];

            return (
              <div
                key={s.number}
                style={{
                  padding: "14px 16px",
                  borderRadius: "16px",
                  backgroundColor: "var(--bg-primary)",
                  border: pct === 100 ? "1px solid var(--brand)" : "1px solid var(--bg-accent)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontWeight: "800", fontSize: "15px", color: "var(--text-main)" }}>
                      {s.number}. سورة {s.name}
                    </div>
                    <div style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                      {s.revelationType} • {s.ayahCount} آية • الجزء {s.juz}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: "800",
                      padding: "4px 9px",
                      borderRadius: "10px",
                      backgroundColor: pct === 100 ? "var(--brand)" : "var(--bg-accent)",
                      color: pct === 100 ? "#fff" : "var(--text-main)",
                    }}
                  >
                    {pct}%
                  </span>
                </div>

                <div style={{ width: "100%", height: "6px", borderRadius: "99px", backgroundColor: "var(--bg-accent)", overflow: "hidden" }}>
                  <div style={{ width: `${pct}%`, height: "100%", backgroundColor: "var(--brand)", transition: "width 0.3s ease" }} />
                </div>

                {rev && (
                  <div style={{ fontSize: "11px", color: "var(--gold)", fontWeight: "700", display: "flex", alignItems: "center", gap: "4px" }}>
                    <Calendar size={12} />
                    <span>المراجعة القادمة: {rev.nextReview}</span>
                  </div>
                )}

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button
                    onClick={() => onOpenSurah(s.number, "memorize")}
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "5px",
                      padding: "7px 10px",
                      borderRadius: "10px",
                      border: "none",
                      backgroundColor: "var(--brand)",
                      color: "#fff",
                      fontSize: "12px",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                  >
                    <Headphones size={13} />
                    <span>حفظ</span>
                  </button>
                  <button
                    onClick={() => onOpenSurah(s.number, "recite")}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "5px",
                      padding: "7px 10px",
                      borderRadius: "10px",
                      border: "1px solid var(--bg-accent)",
                      backgroundColor: "var(--bg-card)",
                      color: "var(--text-main)",
                      fontSize: "12px",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                  >
                    <Mic size={13} />
                    <span>تسميع</span>
                  </button>
                  <button
                    onClick={() => onMarkSurah(s.number, pct < 100)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: "7px 10px",
                      borderRadius: "10px",
                      border: "1px solid var(--bg-accent)",
                      backgroundColor: pct === 100 ? "var(--brand-light)" : "var(--bg-card)",
                      color: pct === 100 ? "var(--brand)" : "var(--text-muted)",
                      fontSize: "12px",
                      fontWeight: "700",
                      cursor: "pointer",
                    }}
                    title={pct === 100 ? "إلغاء تحديد الحفظ" : "تحديد السورة كمحفوظة"}
                  >
                    {pct === 100 ? <Check size={14} /> : <Circle size={14} />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

const fieldLabelStyle: React.CSSProperties = {
  fontSize: "13px",
  fontWeight: "700",
  color: "var(--text-muted)",
  marginBottom: "8px",
};

const choiceBtnStyle = (active: boolean): React.CSSProperties => ({
  padding: "7px 12px",
  borderRadius: "10px",
  borderWidth: "1px",
  borderStyle: "solid",
  borderColor: active ? "var(--brand)" : "var(--bg-accent)",
  backgroundColor: active ? "var(--brand)" : "var(--bg-primary)",
  color: active ? "#fff" : "var(--text-main)",
  fontSize: "12px",
  fontWeight: "700",
  cursor: "pointer",
});
