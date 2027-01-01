import React, { useEffect, useState } from "react";
import { BookOpen, Sun, Moon, User } from "lucide-react";
import {
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
} from "firebase/auth";
import { auth } from "../firebase";

interface LoginProps {
  onLoginSuccess: (userName: string, loginMethod: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const Login: React.FC<LoginProps> = ({ onLoginSuccess, theme, onToggleTheme }) => {
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const getFirebaseErrorCode = (error: unknown) => {
    if (typeof error === "object" && error !== null && "code" in error) {
      return String(error.code);
    }
    return "";
  };

  const getArabicErrorMessage = (code: string) => {
    switch (code) {
      case "auth/invalid-api-key":
        return "إعدادات Firebase غير صحيحة في النسخة المنشورة.";
      case "auth/app-not-authorized":
        return "هذا الموقع غير مصرح له باستخدام مشروع Firebase.";
      case "auth/too-many-requests":
        return "تم إرسال طلبات كثيرة جداً بشكل مؤقت. الرجاء المحاولة لاحقاً.";
      case "auth/network-request-failed":
        return "تعذر الاتصال بالإنترنت. تحقق من الاتصال وحاول مرة أخرى.";
      case "auth/operation-not-allowed":
        return "تسجيل الدخول عبر Google غير مفعّل حالياً في إعدادات الموقع.";
      case "auth/unauthorized-domain":
        return "نطاق الموقع غير مضاف إلى النطاقات المسموح بها في Firebase.";
      case "auth/popup-closed-by-user":
        return "تم إغلاق نافذة تسجيل الدخول قبل إكمال العملية.";
      case "auth/cancelled-popup-request":
        return "تم إلغاء طلب تسجيل الدخول. حاول مرة أخرى.";
      case "auth/internal-error":
        return "حدث خطأ داخل خدمة الحسابات. حاول مرة أخرى بعد قليل.";
      default:
        return code
          ? `تعذر تسجيل الدخول (${code}). حاول مرة أخرى لاحقاً.`
          : "حدث خطأ غير متوقع. الرجاء المحاولة لاحقاً.";
    }
  };

  // Complete Google Sign-In redirect flow on mobile browsers
  useEffect(() => {
    if (!auth) return;
    let active = true;
    getRedirectResult(auth)
      .then((result) => {
        if (!active || !result?.user) return;
        const displayName =
          result.user.displayName || result.user.email?.split("@")[0] || "حافظ توازن";
        onLoginSuccess(displayName, "google");
      })
      .catch((error: unknown) => {
        if (!active) return;
        const code = getFirebaseErrorCode(error);
        if (code && code !== "auth/no-current-user") {
          setErrorMsg(getArabicErrorMessage(code));
        }
      });
    return () => {
      active = false;
    };
  }, [onLoginSuccess]);

  const handleGoogleLogin = async () => {
    setErrorMsg("");
    if (!auth) {
      setErrorMsg("خدمة الحسابات غير متاحة حالياً. يمكنك الدخول كضيف أو المحاولة لاحقاً.");
      return;
    }
    setLoading(true);
    setLoadingMessage("جاري تسجيل الدخول بحساب Google...");
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const displayName =
        result.user.displayName || result.user.email?.split("@")[0] || "حافظ توازن";
      onLoginSuccess(displayName, "google");
    } catch (error: unknown) {
      const code = getFirebaseErrorCode(error);
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        try {
          setLoadingMessage("جاري تحويلك إلى صفحة Google...");
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError: unknown) {
          setErrorMsg(getArabicErrorMessage(getFirebaseErrorCode(redirectError)));
        }
      } else {
        setErrorMsg(getArabicErrorMessage(code));
      }
      setLoading(false);
    }
  };

  const handleGuestLogin = () => {
    if (auth?.currentUser) {
      void signOut(auth).finally(() => onLoginSuccess("ضيف توازن", "guest"));
    } else {
      onLoginSuccess("ضيف توازن", "guest");
    }
  };

  return (
    <div className="login-wrapper">
      <div className="login-blob-left" />
      <div className="login-blob-right" />

      <div className="login-card-responsive login-card" style={{ maxWidth: "430px" }}>
        <button
          onClick={onToggleTheme}
          className="login-theme-toggle"
          title={theme === "dark" ? "الوضع المضيء" : "الوضع الداكن"}
          aria-label={theme === "dark" ? "تفعيل الوضع المضيء" : "تفعيل الوضع الداكن"}
        >
          {theme === "dark" ? (
            <Sun size={18} color="var(--gold)" />
          ) : (
            <Moon size={18} color="var(--brand)" />
          )}
        </button>

        <div className="login-logo-header">
          <div className="login-logo-icon" style={{ color: "var(--brand)" }}>
            <BookOpen size={30} strokeWidth={2.2} />
          </div>
          <h2 className="login-logo-title">توازن</h2>
          <p className="login-logo-subtitle">منصة تحفيظ القرآن الكريم والتلاوة والمراجعة</p>
        </div>

        {loading ? (
          <div className="login-loading-container">
            <div className="login-spinner" />
            <p className="login-loading-text">{loadingMessage}</p>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {errorMsg && (
              <div className="login-error-alert" role="alert">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleLogin}
              className="login-google-btn"
              style={{
                padding: "14px 18px",
                gap: "10px",
                fontSize: "15px",
                fontWeight: 800,
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
              </svg>
              <span>المتابعة بحساب Google</span>
            </button>

            <button
              type="button"
              onClick={handleGuestLogin}
              className="login-guest-btn"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
              }}
            >
              <User size={16} />
              <span>الدخول بدون تسجيل (وضع الضيف)</span>
            </button>

            <p
              style={{
                textAlign: "center",
                fontSize: "12px",
                color: "var(--text-muted)",
                margin: "2px 0 0",
                lineHeight: 1.7,
              }}
            >
              تسجيل الدخول بحساب Google يحفظ تقدمك ويزامن حفظك ومراجعاتك تلقائياً عبر جميع أجهزتك.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
