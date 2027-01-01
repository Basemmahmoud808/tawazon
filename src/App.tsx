import React, { lazy, Suspense, useState, useEffect, useRef, useCallback } from "react";
import { BookOpen, HeartHandshake, X, MessageSquare, Mail, CheckCircle2, Home, Mic, Calendar, Clock, Sparkles, Shield, LogIn, LogOut, Bell, Sun, Moon, User } from "lucide-react";
import { useLocalStorage } from "./hooks/useLocalStorage";
import { useAdminGuard } from "./hooks/useAdminGuard";
import { useQuranMemorization } from "./hooks/useQuranMemorization";
import { useNotifications } from "./hooks/useNotifications";
import { useDeveloperContact } from "./hooks/useDeveloperContact";
import { Login } from "./components/Login";
import { MemorizationDashboard } from "./components/MemorizationDashboard";
import { QuranMemorizer } from "./components/QuranMemorizer";
import { SmartQuranAssistant } from "./components/SmartQuranAssistant";
import { preloadLocalWhisper } from "./utils/localWhisperSingleton";
import { checkGeminiLiveReady, checkGroqProxyReady } from "./hooks/useUniversalArabicSpeech";

// ─── Lazy imports for instant initial load ───────────────────────────────────
const MushafReader     = lazy(() => import("./components/MushafReader").then((m) => ({ default: m.MushafReader })));
const MemorizationPlan = lazy(() => import("./components/MemorizationPlan").then((m) => ({ default: m.MemorizationPlan })));
const AdminPanel       = lazy(() => import("./components/AdminPanel").then((m) => ({ default: m.AdminPanel })));
const PrayerTimes      = lazy(() => import("./components/PrayerTimes").then((m) => ({ default: m.PrayerTimes })));
const Athkar           = lazy(() => import("./components/Athkar").then((m) => ({ default: m.Athkar })));

// ─── Firebase ────────────────────────────────────────────────────────────────
import { signOut, onAuthStateChanged } from "firebase/auth";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebase";

type ActiveTab = "home" | "memorizer" | "mushaf" | "plan" | "prayer" | "athkar" | "admin";

export default function App() {
  // ── Auth & User ────────────────────────────────────────────────────────────
  const [userId, setUserId]         = useState<string>(() => localStorage.getItem("tawazon_current_uid") || "guest");
  const [isLoggedIn, setIsLoggedIn] = useLocalStorage<boolean>("tawazon_logged_in", false);
  const [userName, setUserName]     = useLocalStorage<string>("tawazon_user_name", "");
  const [theme, setTheme]           = useLocalStorage<"light" | "dark">("tawazon_theme", "light");
  const [activeTab, setActiveTab]   = useState<ActiveTab>(() => {
    try {
      const tab = new URLSearchParams(window.location.search).get("tab");
      if (tab === "home" || tab === "memorizer" || tab === "mushaf" || tab === "plan" || tab === "prayer" || tab === "athkar") {
        return tab;
      }
    } catch {}
    return "home";
  });
  const [memorizerMode, setMemorizerMode] = useState<"memorize" | "recite" | "test" | "review">("memorize");
  const isAdmin = useAdminGuard();

  // ── Quran Memorization Data & Actions ──────────────────────────────────────
  const {
    memorizedAyahs,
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
  } = useQuranMemorization(userId);

  const handleOpenSurah = useCallback(
    (surahNumber: number, mode: "memorize" | "recite" | "test" | "review" = "memorize") => {
      setActivePosition(surahNumber, 1);
      setMemorizerMode(mode);
      setActiveTab("memorizer");
    },
    [setActivePosition]
  );

  // ── Notifications (including missed-day & custom reminder time) ────────────
  const { notificationsEnabled, toggleNotifications } = useNotifications(
    isLoggedIn,
    plan.todayMemorizedCount,
    plan.dailyTargetAyahs,
    plan.lastActiveDate,
    plan.reminderTime
  );

  // ── Theme ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    document.body.classList.toggle("dark-mode", theme === "dark");
  }, [theme]);
  const toggleTheme = () => setTheme(theme === "dark" ? "light" : "dark");

  // ── Check cloud streaming engines first; only preload local Whisper if neither is ready ──
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void Promise.all([checkGeminiLiveReady(), checkGroqProxyReady()]).then(
        ([geminiReady, groqReady]) => {
          if (!cancelled && !geminiReady && !groqReady) {
            preloadLocalWhisper();
          }
        }
      );
    }, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // ── Firebase Auth listener ─────────────────────────────────────────────────
  useEffect(() => {
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        const isPasswordOnly =
          user.providerData.length > 0 &&
          user.providerData.every((p) => p.providerId === "password");
        if (isPasswordOnly && !user.emailVerified) {
          setIsLoggedIn(false);
          setUserId("guest");
          return;
        }
        const name = user.displayName || user.email?.split("@")[0] || "حافظ توازن";
        setUserName(name);
        setIsLoggedIn(true);
        setUserId(user.uid);
        localStorage.setItem("tawazon_current_uid", user.uid);
      } else {
        const storedUid = localStorage.getItem("tawazon_current_uid");
        if (storedUid === "guest") {
          setUserId("guest");
        } else {
          setUserId("guest");
          setIsLoggedIn(false);
          setUserName("");
          localStorage.setItem("tawazon_current_uid", "guest");
        }
      }
    });
    return unsub;
  }, [setIsLoggedIn, setUserName]);

  // ── Log user activity ──────────────────────────────────────────────────────
  const lastLoggedKeyRef = useRef<string>("");
  const logUserActivity = useCallback(async (name: string, method: string) => {
    if (!auth || !db) return;
    const uid = auth.currentUser?.uid || "guest";
    const dedupeKey = `${uid}:${method}`;
    if (lastLoggedKeyRef.current === dedupeKey) return;
    lastLoggedKeyRef.current = dedupeKey;

    const fetchWithTimeout = async (url: string, ms = 3000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        return await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let ip = "unknown", city = "", country = "";
      try {
        const ipRes = await fetchWithTimeout("https://api.ipify.org?format=json");
        if (ipRes.ok) {
          const ipData = await ipRes.json();
          ip = ipData.ip || "unknown";
          if (ip !== "unknown") {
            const geoRes = await fetchWithTimeout(`https://ipapi.co/${ip}/json/`);
            if (geoRes.ok) {
              const geoData = await geoRes.json();
              city = geoData.city || "";
              country = geoData.country_name || "";
            }
          }
        }
      } catch {}
      await addDoc(collection(db, "user_activity"), {
        uid,
        name,
        email: auth.currentUser?.email || "",
        phone: auth.currentUser?.phoneNumber || "",
        method,
        ip,
        city,
        country,
        timestamp: Date.now(),
        loginCount: 1,
        serverTime: serverTimestamp(),
      });
    } catch {}
  }, []);

  const handleLoginSuccess = useCallback((name: string, method: string) => {
    setUserName(name);
    setIsLoggedIn(true);
    if (auth?.currentUser && method !== "guest") {
      setUserId(auth.currentUser.uid);
      localStorage.setItem("tawazon_current_uid", auth.currentUser.uid);
    } else {
      setUserId("guest");
      localStorage.setItem("tawazon_current_uid", "guest");
    }
    void logUserActivity(name, method);
  }, [logUserActivity, setIsLoggedIn, setUserName]);

  const [showAuthModal, setShowAuthModal] = useState(false);

  const performLogout = async () => {
    setShowAuthModal(false);
    lastLoggedKeyRef.current = "";
    try { if (auth?.currentUser) await signOut(auth); } catch {}
    setIsLoggedIn(false);
    setUserName("");
    setUserId("guest");
    localStorage.setItem("tawazon_current_uid", "guest");
    if (activeTab === "admin") setActiveTab("home");
  };

  const handleLogout = () => {
    if (userId === "guest") {
      // Guest clicked "تسجيل الدخول" — go straight to Login page without an annoying confirm box
      void performLogout();
      return;
    }
    setShowAuthModal(true);
  };

  // ── Welcome / Onboarding Modal ─────────────────────────────────────────────
  const [showDuaModal, setShowDuaModal] = useState<boolean>(() => {
    try { return !localStorage.getItem("tawazon_quran_welcome_v1"); } catch { return true; }
  });
  const [onboardingStep, setOnboardingStep] = useState(1);
  const handleDismissDua = () => {
    setShowDuaModal(false);
    try { localStorage.setItem("tawazon_quran_welcome_v1", "true"); } catch {}
  };

  // ── Developer Contact ──────────────────────────────────────────────────────
  const [showDeveloperModal, setShowDeveloperModal] = useState(false);
  const devContact = useDeveloperContact(userId, userName);

  // ─────────────────────────────────────────────────────────────────────────
  if (!isLoggedIn) {
    return <Login onLoginSuccess={handleLoginSuccess} theme={theme} onToggleTheme={toggleTheme} />;
  }

  return (
    <div className="app-container">
      {/* ── Welcome Modal ── */}
      {showDuaModal && (
        <div style={modalOverlayStyle}>
          <div style={{ ...duaModalContentStyle, maxWidth: "460px", padding: "28px 24px" }}>
            {onboardingStep === 1 && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
                <div style={{ width: "64px", height: "64px", borderRadius: "18px", backgroundColor: "var(--brand-light)", color: "var(--brand)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "14px" }}>
                  <BookOpen size={32} />
                </div>
                <h3 style={{ margin: "0 0 12px", color: "var(--brand)", fontSize: "20px", fontWeight: "900", fontFamily: "Thmanyah Serif Display, serif" }}>
                  مرحباً بك في توازن لتحفيظ القرآن
                </h3>
                <p style={{ margin: "0 0 20px", fontSize: "13px", lineHeight: "1.8", color: "var(--text-main)", textAlign: "center" }}>
                  منصتك التفاعلية لحفظ كتاب الله: استمع وكرّر الآيات بصوت كبار القراء، سمّع بالمايكروفون مع تصحيح فوري كلمة بكلمة، وتابع خطتك اليومية ومراجعاتك المتباعدة بسهولة.
                </p>
                <button
                  onClick={() => setOnboardingStep(2)}
                  style={duaModalBtnStyle}
                  onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.02)")}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
                >
                  الخطوة التالية
                </button>
              </div>
            )}

            {onboardingStep === 2 && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%" }}>
                <div style={{ width: "64px", height: "64px", borderRadius: "18px", backgroundColor: "var(--gold-light)", color: "var(--gold)", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "14px" }}>
                  <HeartHandshake size={32} />
                </div>
                <h3 style={{ margin: "0 0 12px", color: "var(--brand)", fontSize: "19px", fontWeight: "900", fontFamily: "Thmanyah Serif Display, serif" }}>
                  دعاء من القلب
                </h3>
                <p style={{ margin: "0 0 20px", fontSize: "13px", lineHeight: "1.8", color: "var(--text-main)", fontWeight: "800", textAlign: "center" }}>
                  اللهم اجعل القرآن ربيع قلوبنا ونور صدورنا. نرجو منك الدعاء بالخير والبركة والتوفيق لصاحب هذا الموقع وعائلته.
                </p>
                <button
                  onClick={handleDismissDua}
                  style={duaModalBtnStyle}
                  onMouseEnter={(e) => (e.currentTarget.style.transform = "scale(1.02)")}
                  onMouseLeave={(e) => (e.currentTarget.style.transform = "scale(1)")}
                >
                  اللهم آمين، لنبدأ الحفظ
                </button>
              </div>
            )}

            <div style={{ display: "flex", gap: "8px", justifyContent: "center", marginTop: "16px" }}>
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", backgroundColor: onboardingStep === 1 ? "var(--brand)" : "var(--bg-accent)", transition: "all 0.2s" }} />
              <span style={{ width: "8px", height: "8px", borderRadius: "50%", backgroundColor: onboardingStep === 2 ? "var(--brand)" : "var(--bg-accent)", transition: "all 0.2s" }} />
            </div>
          </div>
        </div>
      )}

      {/* ── Brand Title ── */}
      <div style={{ textAlign: "center", marginTop: "28px", marginBottom: "6px" }}>
        <h1 className="logo-text" style={{ fontSize: "36px", color: "var(--brand)", fontFamily: "Thmanyah Serif Display, serif", fontWeight: "bold", letterSpacing: "-0.5px", margin: 0 }}>
          توازن
        </h1>
        <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--text-muted)", fontWeight: "700" }}>
          منصة تحفيظ القرآن الكريم والتلاوة والمراجعة
        </p>
      </div>

      {/* ── Navigation ── */}
      <nav className="nav-links">
        {[
          { id: "home",      label: "الرئيسية", Icon: Home },
          { id: "memorizer", label: "التحفيظ",  Icon: Mic },
          { id: "mushaf",    label: "المصحف",   Icon: BookOpen },
          { id: "plan",      label: "الخطة",    Icon: Calendar },
          { id: "prayer",    label: "الصلوات",  Icon: Clock },
          { id: "athkar",    label: "الأذكار",  Icon: Sparkles },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`nav-button ${activeTab === id ? "active" : ""}`}
            onClick={() => setActiveTab(id as ActiveTab)}
          >
            <Icon size={17} />
            <span>{label}</span>
          </button>
        ))}
        {isAdmin && (
          <button
            className={`nav-button ${activeTab === "admin" ? "active" : ""}`}
            onClick={() => setActiveTab("admin")}
          >
            <Shield size={17} />
            <span>الإدارة</span>
          </button>
        )}
      </nav>

      {/* ── Top Professional Account & Utility Bar ── */}
      <div style={utilityBarContainerStyle}>
        <div style={cardHeaderBarStyle}>
          {userId === "guest" ? (
            <button
              onClick={handleLogout}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "999px",
                border: "none",
                backgroundColor: "var(--brand)",
                color: "#FFFFFF",
                fontSize: "13px",
                fontWeight: "700",
                cursor: "pointer",
                boxShadow: "0 4px 12px rgba(17, 91, 61, 0.22)",
                whiteSpace: "nowrap",
              }}
              title="سجّل دخولك لحفظ تقدمك ومزامنته عبر أجهزتك"
            >
              <LogIn size={15} />
              <span>تسجيل الدخول</span>
            </button>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
              <div style={userAvatarCircleMini}>
                {userName?.trim() ? userName.trim().charAt(0) : <User size={16} />}
              </div>
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span style={{ fontSize: "13px", fontWeight: "800", color: "var(--text-main)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {userName || "حافظ توازن"}
                </span>
                <span style={{ fontSize: "11px", color: "var(--brand)", fontWeight: "700", display: "flex", alignItems: "center", gap: "4px" }}>
                  <span style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "#22C55E", display: "inline-block" }} />
                  <span>حساب متزامن</span>
                </span>
              </div>
              <button
                onClick={handleLogout}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "6px 10px",
                  borderRadius: "10px",
                  border: "1px solid var(--bg-accent)",
                  backgroundColor: "var(--bg-primary)",
                  color: "var(--text-muted)",
                  fontSize: "11px",
                  fontWeight: "700",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
                title="تسجيل الخروج"
              >
                <LogOut size={13} />
                <span>خروج</span>
              </button>
            </div>
          )}

          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexShrink: 0 }}>
            <button
              onClick={toggleNotifications}
              style={{
                ...cardHeaderIconBtnStyle,
                borderColor: notificationsEnabled ? "var(--brand)" : "var(--bg-accent)",
                backgroundColor: notificationsEnabled ? "var(--brand-light)" : "var(--bg-primary)",
                color: notificationsEnabled ? "var(--brand)" : "var(--text-muted)",
              }}
              title={notificationsEnabled ? "إيقاف الإشعارات" : "تفعيل الإشعارات"}
            >
              <Bell size={16} />
            </button>
            <button
              onClick={toggleTheme}
              style={{
                ...cardHeaderIconBtnStyle,
                backgroundColor: "var(--bg-primary)",
              }}
              title={theme === "dark" ? "الوضع النهاري" : "الوضع الليلي"}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              onClick={() => setShowDeveloperModal(true)}
              style={{
                ...cardHeaderIconBtnStyle,
                backgroundColor: "var(--bg-primary)",
              }}
              title="تواصل مع المطور"
            >
              <MessageSquare size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* ── Main Content ── */}
      <main className="main-content">
        {activeTab === "home" && (
          <div style={focusedContainerStyle}>
            <MemorizationDashboard
              userName={userName}
              plan={plan}
              memorizedAyahs={memorizedAyahs}
              stats={stats}
              onOpenSurah={handleOpenSurah}
              onRecordReview={recordReview}
              onOpenPlan={() => setActiveTab("plan")}
            />
          </div>
        )}

        {activeTab === "memorizer" && (
          <div style={focusedContainerStyle}>
            <QuranMemorizer
              surahNumber={plan.activeSurah}
              initialMode={memorizerMode}
              reciterId={plan.reciterId}
              memorizedAyahs={memorizedAyahs[plan.activeSurah] || []}
              recitedAyahsCount={stats.totalRecitedAyahs}
              reviewedAyahsCount={stats.totalReviewedAyahs}
              overallProgressPercent={stats.overallProgressPercent}
              onSelectSurah={(num) => setActivePosition(num, 1)}
              onChangeReciter={setReciterId}
              onToggleAyah={toggleAyahMemorized}
              onMarkRange={markRangeMemorized}
              onMarkSurah={markSurahMemorized}
              onRecordReview={recordReview}
              onRecordRecitedAyah={recordRecitedAyah}
              onRecordReviewedAyahs={recordReviewedAyahs}
            />
          </div>
        )}

        {activeTab === "mushaf" && (
          <Suspense fallback={<div style={focusedContainerStyle}><div className="card">جاري تحميل المصحف...</div></div>}>
            <div style={focusedContainerStyle}>
              <MushafReader onOpenSurahToMemorize={(num) => handleOpenSurah(num, "memorize")} />
            </div>
          </Suspense>
        )}

        {activeTab === "plan" && (
          <Suspense fallback={<div style={focusedContainerStyle}><div className="card">جاري تحميل خطة الحفظ...</div></div>}>
            <div style={focusedContainerStyle}>
              <MemorizationPlan
                plan={plan}
                memorizedAyahs={memorizedAyahs}
                reviewSchedule={reviewSchedule}
                totalMemorizedAyahs={stats.totalMemorizedAyahs}
                onSetDailyTarget={setDailyTarget}
                onChangeReciter={setReciterId}
                onUpdateCustomPlan={updateCustomPlan}
                onOpenSurah={handleOpenSurah}
                onMarkSurah={markSurahMemorized}
              />
            </div>
          </Suspense>
        )}

        {activeTab === "prayer" && (
          <Suspense fallback={<div style={focusedContainerStyle}><div className="card">جاري التحميل...</div></div>}>
            <div style={focusedContainerStyle}><PrayerTimes /></div>
          </Suspense>
        )}

        {activeTab === "athkar" && (
          <Suspense fallback={<div style={focusedContainerStyle}><div className="card">جاري التحميل...</div></div>}>
            <div style={focusedContainerStyle}><Athkar /></div>
          </Suspense>
        )}

        {activeTab === "admin" && isAdmin && (
          <Suspense fallback={<div style={focusedContainerStyle}><div className="card">جاري تحميل لوحة الإدارة...</div></div>}>
            <div style={focusedContainerStyle}><AdminPanel /></div>
          </Suspense>
        )}
      </main>

      {/* ── Footer ── */}
      <footer className="footer">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px", marginBottom: "16px" }}>
          <h4 style={{ ...footerBrandName, margin: 0 }}>منصة توازن لتحفيظ القرآن الكريم</h4>
          <div style={{ display: "flex", gap: "14px", justifyContent: "center" }}>
            <a href="https://wa.me/201092610252" target="_blank" rel="noopener noreferrer" style={footerContactIconStyle} title="واتساب">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
              </svg>
            </a>
            <a href="mailto:basemmahmoud545@gmail.com" style={footerContactIconStyle} title="البريد الإلكتروني">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
            </a>
          </div>
        </div>
        <p style={{ ...footerCredit, marginTop: "8px", fontWeight: "bold", color: "var(--brand)" }}>تم التطوير بواسطة باسم محمود</p>
        <p style={footerCredit}>جميع الحقوق محفوظة لـ توازن © {new Date().getFullYear()}</p>
      </footer>

      {/* ── Smart Quran Assistant (100% Free) ── */}
      <SmartQuranAssistant
        activeSurah={plan.activeSurah}
        memorizedAyahs={memorizedAyahs}
        totalMemorizedAyahs={stats.totalMemorizedAyahs}
        totalRecitedAyahs={stats.totalRecitedAyahs}
        totalReviewedAyahs={stats.totalReviewedAyahs}
        overallProgressPercent={stats.overallProgressPercent}
        dueReviewsCount={stats.dueReviews.length}
        onOpenSurah={handleOpenSurah}
        onSetDailyTarget={setDailyTarget}
      />

      {/* ── Styled Logout Confirmation Modal ── */}
      {showAuthModal && (
        <div style={modalOverlayStyle} onClick={() => setShowAuthModal(false)}>
          <div
            style={{ ...duaModalContentStyle, maxWidth: "400px", padding: "26px 24px" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                width: "52px",
                height: "52px",
                borderRadius: "16px",
                backgroundColor: "var(--brand-light)",
                color: "var(--brand)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: "14px",
              }}
            >
              <LogOut size={24} />
            </div>
            <h3 style={{ margin: "0 0 8px", color: "var(--text-main)", fontSize: "18px", fontWeight: "900", fontFamily: "Thmanyah Serif Display, serif" }}>
              تسجيل الخروج
            </h3>
            <p style={{ margin: "0 0 22px", fontSize: "13px", lineHeight: "1.7", color: "var(--text-muted)" }}>
              هل ترغب في تسجيل الخروج من حسابك؟ تقدمك محفوظ في السحابة ويمكنك العودة في أي وقت.
            </p>
            <div style={{ display: "flex", gap: "10px", width: "100%" }}>
              <button
                onClick={() => void performLogout()}
                style={{
                  flex: 1,
                  padding: "11px",
                  borderRadius: "12px",
                  border: "none",
                  backgroundColor: "#DC2626",
                  color: "#FFFFFF",
                  fontWeight: "800",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                نعم، خروج
              </button>
              <button
                onClick={() => setShowAuthModal(false)}
                style={{
                  flex: 1,
                  padding: "11px",
                  borderRadius: "12px",
                  border: "1px solid var(--bg-accent)",
                  backgroundColor: "var(--bg-primary)",
                  color: "var(--text-main)",
                  fontWeight: "700",
                  fontSize: "13px",
                  cursor: "pointer",
                }}
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Developer Modal ── */}
      {showDeveloperModal && (
        <div style={modalOverlayStyle} onClick={() => setShowDeveloperModal(false)}>
          <div style={{ ...duaModalContentStyle, maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginBottom: "16px" }}>
              <h3 style={{ margin: 0, fontFamily: "Thmanyah Serif Display, serif", color: "var(--brand)" }}>تواصل مع المطور</h3>
              <button onClick={() => setShowDeveloperModal(false)} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", display: "flex", alignItems: "center" }}>
                <X size={20} />
              </button>
            </div>

            {devContact.sentSuccess ? (
              <div style={{ padding: "30px 10px", color: "var(--brand)", fontWeight: "bold", display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
                <CheckCircle2 size={32} />
                <p style={{ fontSize: "16px", margin: 0 }}>تم إرسال اقتراحك بنجاح</p>
                <p style={{ fontSize: "13px", color: "var(--text-muted)", margin: 0 }}>شكراً لك على مساعدتنا في تحسين توازن.</p>
              </div>
            ) : (
              <form onSubmit={devContact.submit} style={{ width: "100%", display: "flex", flexDirection: "column", gap: "14px", textAlign: "right" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontSize: "13px", fontWeight: "bold", color: "var(--text-muted)" }}>نوع الرسالة</label>
                  <select value={devContact.msgType} onChange={(e: any) => devContact.setMsgType(e.target.value)}
                    style={{ padding: "10px", borderRadius: "10px", border: "1px solid var(--bg-accent)", backgroundColor: "var(--bg-primary)", color: "var(--text-main)", fontFamily: "inherit", outline: "none" }}
                  >
                    <option value="color_theme">تعديل ألوان وتصميم</option>
                    <option value="add_feature">طلب إضافة ميزة</option>
                    <option value="report_bug">الإبلاغ عن مشكلة</option>
                    <option value="other">اقتراح عام / أخرى</option>
                  </select>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontSize: "13px", fontWeight: "bold", color: "var(--text-muted)" }}>اقتراحك أو رسالتك</label>
                  <textarea rows={4} value={devContact.msgText} onChange={(e) => devContact.setMsgText(e.target.value)}
                    placeholder="اكتب هنا ما تحتاجه..." required
                    style={{ padding: "12px", borderRadius: "10px", border: "1px solid var(--bg-accent)", backgroundColor: "var(--bg-primary)", color: "var(--text-main)", fontFamily: "inherit", outline: "none", resize: "none" }}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <label style={{ fontSize: "13px", fontWeight: "bold", color: "var(--text-muted)" }}>طريقة التواصل معك (اختياري)</label>
                  <input type="text" value={devContact.contact} onChange={(e) => devContact.setContact(e.target.value)}
                    placeholder="رقم هاتف أو بريد إلكتروني"
                    style={{ padding: "10px", borderRadius: "10px", border: "1px solid var(--bg-accent)", backgroundColor: "var(--bg-primary)", color: "var(--text-main)", fontFamily: "inherit", outline: "none" }}
                  />
                </div>
                <button type="submit" disabled={devContact.sending}
                  style={{ ...duaModalBtnStyle, marginTop: "10px", opacity: devContact.sending ? 0.7 : 1, cursor: devContact.sending ? "not-allowed" : "pointer" }}
                >
                  {devContact.sending ? "جاري الإرسال..." : "إرسال الرسالة للمطور (مباشر)"}
                </button>
                <div style={{ display: "flex", gap: "10px", marginTop: "4px" }}>
                  <button type="button" onClick={devContact.sendWhatsApp}
                    style={{ flex: 1, padding: "10px", borderRadius: "10px", backgroundColor: "#25D366", color: "#ffffff", border: "none", fontWeight: "bold", fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                  >
                    <MessageSquare size={14} />
                    <span>إرسال عبر واتساب</span>
                  </button>
                  <button type="button" onClick={devContact.sendEmail}
                    style={{ flex: 1, padding: "10px", borderRadius: "10px", backgroundColor: "#ea4335", color: "#ffffff", border: "none", fontWeight: "bold", fontSize: "12px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                  >
                    <Mail size={14} />
                    <span>إرسال عبر الإيميل</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const utilityBarContainerStyle: React.CSSProperties = {
  width: "100%",
  maxWidth: "1000px",
  margin: "0 auto 14px",
  padding: "0 16px",
};

const cardHeaderBarStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  backgroundColor: "var(--bg-card)",
  borderRadius: "18px",
  padding: "10px 16px",
  border: "1px solid var(--bg-accent)",
  boxShadow: "var(--shadow-card)",
};

const userAvatarCircleMini: React.CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  backgroundColor: "var(--brand)",
  color: "white",
  fontWeight: "800",
  fontSize: "14px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  boxShadow: "0 4px 10px rgba(17,91,61,0.15)",
};

const cardHeaderIconBtnStyle: React.CSSProperties = {
  background: "transparent",
  border: "1px solid var(--bg-accent)",
  borderRadius: "50%",
  width: "36px",
  height: "36px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  color: "var(--text-muted)",
  transition: "all 0.2s ease",
  outline: "none",
};

const focusedContainerStyle: React.CSSProperties = { width: "100%", maxWidth: "1000px", margin: "0 auto" };
const footerBrandName: React.CSSProperties = { margin: "0 0 4px", fontSize: "15px", fontWeight: "800", color: "var(--text-main)" };
const footerContactIconStyle: React.CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "50%",
  border: "1.5px solid var(--bg-accent)",
  backgroundColor: "var(--bg-card)",
  color: "var(--brand)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  transition: "all 0.2s ease",
  outline: "none",
};
const footerCredit: React.CSSProperties = { margin: 0, fontSize: "11px", color: "var(--text-muted)", opacity: 0.7 };
const modalOverlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: "rgba(0,0,0,0.6)",
  backdropFilter: "blur(8px)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 10000,
  padding: "20px",
};
const duaModalContentStyle: React.CSSProperties = {
  backgroundColor: "var(--bg-card)",
  borderRadius: "24px",
  padding: "32px 24px",
  maxWidth: "380px",
  width: "100%",
  maxHeight: "90vh",
  overflowY: "auto",
  boxShadow: "0 20px 40px rgba(0,0,0,0.18)",
  border: "1.5px solid var(--bg-accent)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  textAlign: "center",
};
const duaModalBtnStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px",
  borderRadius: "14px",
  backgroundColor: "var(--brand)",
  color: "white",
  border: "none",
  fontWeight: "900",
  fontSize: "14px",
  cursor: "pointer",
  boxShadow: "0 4px 12px rgba(17,91,61,0.2)",
  transition: "all 0.2s ease",
  outline: "none",
};
