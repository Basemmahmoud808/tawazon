import React, { useState, useEffect, useMemo } from "react";
import {
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Headphones,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { SURAHS } from "../data/surahs";

interface PageAyah {
  numberInSurah: number;
  text: string;
  surahNumber: number;
  surahName: string;
  tafsir?: string;
}

interface MushafReaderProps {
  onOpenSurahToMemorize: (surahNumber: number) => void;
}

const BOOKMARK_STORAGE_KEY = "tawazon_mushaf_bookmark_page_v1";
const pageCache = new Map<number, PageAyah[]>();

function toArabicDigits(n: number): string {
  return n.toString().replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

export const MushafReader: React.FC<MushafReaderProps> = ({ onOpenSurahToMemorize }) => {
  const [page, setPage] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(BOOKMARK_STORAGE_KEY));
      if (saved >= 1 && saved <= 604) return saved;
    } catch {}
    return 1;
  });
  const [bookmarkedPage, setBookmarkedPage] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(BOOKMARK_STORAGE_KEY));
      return saved >= 1 && saved <= 604 ? saved : null;
    } catch {
      return null;
    }
  });

  const [viewMode, setViewMode] = useState<"text" | "image">("text");
  const [showTafsir, setShowTafsir] = useState(false);
  const [fontSize, setFontSize] = useState(24);
  const [pageAyahs, setPageAyahs] = useState<PageAyah[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageInput, setPageInput] = useState("1");

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  // Determine current Surah based on pageStart
  const currentSurah = useMemo(() => {
    let match = SURAHS[0];
    for (const s of SURAHS) {
      if (s.pageStart <= page) match = s;
      else break;
    }
    return match;
  }, [page]);

  // Fetch Uthmani text + Al-Muyassar Tafsir for current page
  useEffect(() => {
    if (viewMode !== "text") return;
    const cached = pageCache.get(page);
    if (cached) {
      setPageAyahs(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    Promise.all([
      fetch(`https://api.alquran.cloud/v1/page/${page}/quran-uthmani`).then((r) => r.json()),
      fetch(`https://api.alquran.cloud/v1/page/${page}/ar.muyassar`).then((r) => r.json()),
    ])
      .then(([uthmaniJson, tafsirJson]) => {
        if (cancelled) return;
        const uAyahs = uthmaniJson?.data?.ayahs || [];
        const tAyahs = tafsirJson?.data?.ayahs || [];
        const merged: PageAyah[] = uAyahs.map((a: any, idx: number) => ({
          numberInSurah: a.numberInSurah,
          text: a.text,
          surahNumber: a.surah?.number || currentSurah.number,
          surahName: a.surah?.name || currentSurah.name,
          tafsir: tAyahs[idx]?.text || "",
        }));
        pageCache.set(page, merged);
        setPageAyahs(merged);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [page, viewMode, currentSurah.number, currentSurah.name]);

  const handleBookmark = () => {
    try {
      localStorage.setItem(BOOKMARK_STORAGE_KEY, String(page));
      setBookmarkedPage(page);
    } catch {}
  };

  const goToPage = (p: number) => {
    const safe = Math.max(1, Math.min(604, p));
    setPage(safe);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px", width: "100%" }}>
      {/* ── Top Controls Bar ── */}
      <div
        className="card"
        style={{
          padding: "18px 20px",
          borderRadius: "20px",
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--bg-accent)",
          boxShadow: "var(--shadow-card)",
          display: "flex",
          flexDirection: "column",
          gap: "14px",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--brand)", fontWeight: "800", fontSize: "18px", fontFamily: "Thmanyah Serif Display, serif" }}>
              <BookOpen size={20} />
              <span>المصحف الشريف</span>
            </div>

            <select
              value={currentSurah.number}
              onChange={(e) => {
                const s = SURAHS.find((item) => item.number === Number(e.target.value));
                if (s) goToPage(s.pageStart);
              }}
              style={controlSelectStyle}
            >
              {SURAHS.map((s) => (
                <option key={s.number} value={s.number}>
                  {s.number}. سورة {s.name} (ص {s.pageStart})
                </option>
              ))}
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                goToPage(Number(pageInput) || 1);
              }}
              style={{ display: "flex", alignItems: "center", gap: "6px" }}
            >
              <span style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: "700" }}>صفحة:</span>
              <input
                type="number"
                min={1}
                max={604}
                value={pageInput}
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={() => goToPage(Number(pageInput) || page)}
                style={{
                  width: "64px",
                  padding: "6px 8px",
                  borderRadius: "10px",
                  border: "1px solid var(--bg-accent)",
                  backgroundColor: "var(--bg-primary)",
                  color: "var(--text-main)",
                  fontSize: "13px",
                  fontWeight: "700",
                  textAlign: "center",
                }}
              />
              <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>من 604</span>
            </form>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <button
              onClick={() => setViewMode("text")}
              style={toggleBtnStyle(viewMode === "text")}
            >
              <FileText size={14} />
              <span>نص عثماني</span>
            </button>
            <button
              onClick={() => setViewMode("image")}
              style={toggleBtnStyle(viewMode === "image")}
            >
              <ImageIcon size={14} />
              <span>صفحة مصحف المدينة</span>
            </button>
            <button
              onClick={handleBookmark}
              style={{
                ...pillBtnStyle,
                borderColor: bookmarkedPage === page ? "var(--gold)" : "var(--bg-accent)",
                backgroundColor: bookmarkedPage === page ? "var(--gold-light)" : "var(--bg-primary)",
                color: bookmarkedPage === page ? "var(--gold)" : "var(--text-main)",
              }}
            >
              <Bookmark size={14} />
              <span>{bookmarkedPage === page ? "محفوظة كعلامة" : "حفظ علامة التوقف"}</span>
            </button>
            <button
              onClick={() => onOpenSurahToMemorize(currentSurah.number)}
              style={{
                ...pillBtnStyle,
                backgroundColor: "var(--brand)",
                borderColor: "var(--brand)",
                color: "#fff",
              }}
            >
              <Headphones size={14} />
              <span>احفظ سورة {currentSurah.name}</span>
            </button>
          </div>
        </div>

        {viewMode === "text" && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", paddingTop: "10px", borderTop: "1px solid var(--bg-accent)" }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <button onClick={() => setFontSize((s) => Math.max(18, s - 2))} style={pillBtnStyle} title="تصغير الخط">
                <ZoomOut size={14} />
              </button>
              <span style={{ fontSize: "12px", fontWeight: "700", color: "var(--text-muted)" }}>حجم الخط: {fontSize}</span>
              <button onClick={() => setFontSize((s) => Math.min(34, s + 2))} style={pillBtnStyle} title="تكبير الخط">
                <ZoomIn size={14} />
              </button>
            </div>

            <button
              onClick={() => setShowTafsir((v) => !v)}
              style={{
                ...pillBtnStyle,
                borderColor: showTafsir ? "var(--gold)" : "var(--bg-accent)",
                backgroundColor: showTafsir ? "var(--gold-light)" : "var(--bg-primary)",
                color: showTafsir ? "var(--gold)" : "var(--text-main)",
              }}
            >
              <Sparkles size={14} />
              <span>{showTafsir ? "إخفاء التفسير الميسر" : "إظهار التفسير الميسر"}</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Page Content ── */}
      <div
        className="card"
        style={{
          padding: "26px 24px",
          borderRadius: "22px",
          backgroundColor: "var(--bg-card)",
          border: "1px solid var(--bg-accent)",
          boxShadow: "var(--shadow-card)",
        }}
      >
        {viewMode === "image" ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
            <img
              src={`https://cdn.jsdelivr.net/gh/GovarJabbar/Quran-PNG@master/${String(page).padStart(3, "0")}.png`}
              alt={`مصحف المدينة صفحة ${page}`}
              onError={(e: any) => {
                e.target.onerror = null;
                e.target.src = `https://everyayah.com/data/quranpages/page${String(page).padStart(3, "0")}.png`;
              }}
              style={{
                maxWidth: "100%",
                maxHeight: "760px",
                borderRadius: "12px",
                boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
              }}
            />
          </div>
        ) : loading ? (
          <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--brand)", fontWeight: "700" }}>
            جاري تحميل الصفحة {page}...
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div
              style={{
                fontFamily: "'Amiri Quran', 'Thmanyah Serif Display', serif",
                fontSize: `${fontSize}px`,
                lineHeight: "2.25",
                color: "var(--text-main)",
                textAlign: "justify",
                direction: "rtl",
              }}
            >
              {pageAyahs.map((a, idx) => {
                const isNewSurah = idx === 0 || pageAyahs[idx - 1].surahNumber !== a.surahNumber;
                return (
                  <React.Fragment key={`${a.surahNumber}_${a.numberInSurah}`}>
                    {isNewSurah && a.numberInSurah === 1 && (
                      <div
                        style={{
                          textAlign: "center",
                          margin: "14px 0 10px",
                          padding: "10px",
                          borderRadius: "12px",
                          backgroundColor: "var(--brand-light)",
                          color: "var(--brand)",
                          fontSize: "20px",
                          fontWeight: "800",
                        }}
                      >
                        {a.surahName}
                      </div>
                    )}
                    <span>
                      {a.text}{" "}
                      <span style={{ color: "var(--gold)", fontSize: `${Math.max(15, fontSize - 4)}px` }}>
                        ﴿{toArabicDigits(a.numberInSurah)}﴾
                      </span>{" "}
                    </span>
                  </React.Fragment>
                );
              })}
            </div>

            {showTafsir && (
              <div
                style={{
                  marginTop: "14px",
                  paddingTop: "16px",
                  borderTop: "1px solid var(--bg-accent)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                }}
              >
                <h4 style={{ margin: 0, color: "var(--gold)", fontSize: "15px", fontWeight: "800" }}>
                  التفسير الميسر لآيات الصفحة:
                </h4>
                {pageAyahs.map((a) => (
                  <div
                    key={`t_${a.surahNumber}_${a.numberInSurah}`}
                    style={{
                      padding: "10px 14px",
                      borderRadius: "12px",
                      backgroundColor: "var(--bg-primary)",
                      fontSize: "13px",
                      lineHeight: "1.8",
                    }}
                  >
                    <strong style={{ color: "var(--brand)" }}>
                      ({a.surahName} - آية {a.numberInSurah}):{" "}
                    </strong>
                    <span>{a.tafsir}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Bottom Page Navigation */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "22px", paddingTop: "16px", borderTop: "1px solid var(--bg-accent)" }}>
          <button
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            style={{ ...pillBtnStyle, opacity: page <= 1 ? 0.4 : 1 }}
          >
            <ChevronRight size={16} />
            <span>الصفحة السابقة</span>
          </button>

          <span style={{ fontSize: "13px", fontWeight: "800", color: "var(--text-muted)" }}>
            صفحة {page} من 604
          </span>

          <button
            onClick={() => goToPage(page + 1)}
            disabled={page >= 604}
            style={{ ...pillBtnStyle, opacity: page >= 604 ? 0.4 : 1 }}
          >
            <span>الصفحة التالية</span>
            <ChevronLeft size={16} />
          </button>
        </div>
      </div>
    </div>
  );
};

const controlSelectStyle: React.CSSProperties = {
  padding: "8px 12px",
  borderRadius: "12px",
  border: "1px solid var(--bg-accent)",
  backgroundColor: "var(--bg-primary)",
  color: "var(--text-main)",
  fontSize: "13px",
  fontWeight: "700",
};

const pillBtnStyle: React.CSSProperties = {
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

const toggleBtnStyle = (active: boolean): React.CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: "6px",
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
