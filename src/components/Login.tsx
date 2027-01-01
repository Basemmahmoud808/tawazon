import React, { useEffect, useState } from "react";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  signOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
} from "firebase/auth";
import { auth } from "../firebase";
import { validateRegistrationEmail } from "../utils/emailValidation";

interface LoginProps {
  onLoginSuccess: (userName: string, loginMethod: string) => void;
  theme: "light" | "dark";
  onToggleTheme: () => void;
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

function isUnverifiedPasswordUser(user: NonNullable<typeof auth>["currentUser"]): boolean {
  if (!user || user.emailVerified) return false;
  return user.providerData.length > 0 && user.providerData.every((p) => p.providerId === "password");
}

export const Login: React.FC<LoginProps> = ({ onLoginSuccess, theme, onToggleTheme }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [emailName, setEmailName] = useState("");

  const [verificationPending, setVerificationPending] = useState<boolean>(() =>
    isUnverifiedPasswordUser(auth?.currentUser ?? null)
  );
  const [pendingEmail, setPendingEmail] = useState<string>(() =>
    isUnverifiedPasswordUser(auth?.currentUser ?? null) ? auth?.currentUser?.email || "" : ""
  );
  const [resendCooldown, setResendCooldown] = useState(0);
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const getFirebaseErrorCode = (error: unknown) => {
    if (typeof error === "object" && error !== null && "code" in error) {
      return String(error.code);
    }
    return "";
  };

  const getArabicErrorMessage = (code: string) => {
    switch (code) {
      case "auth/invalid-email":
        return "البريد الإلكتروني المدخل غير صحيح.";
      case "auth/user-disabled":
        return "لقد تم إيقاف هذا الحساب.";
      case "auth/user-not-found":
      case "auth/wrong-password":
      case "auth/invalid-credential":
        return "تعذّر تسجيل الدخول. تحقق من البيانات المدخلة وحاول مرة أخرى.";
      case "auth/email-already-in-use":
        return "تعذّر إكمال التسجيل بهذه البيانات. إذا كان لديك حساب بالفعل فجرّب تسجيل الدخول أو استعادة كلمة المرور.";
      case "auth/invalid-api-key":
        return "إعدادات Firebase غير صحيحة في النسخة المنشورة.";
      case "auth/app-not-authorized":
        return "هذا الموقع غير مصرح له باستخدام مشروع Firebase.";
      case "auth/weak-password":
        return "كلمة المرور ضعيفة جداً. يجب أن تتكون من 8 أحرف على الأقل.";
      case "auth/too-many-requests":
        return "تم إرسال طلبات كثيرة جداً بشكل مؤقت. الرجاء المحاولة لاحقاً.";
      case "auth/network-request-failed":
        return "تعذر الاتصال بالإنترنت. تحقق من الاتصال وحاول مرة أخرى.";
      case "auth/operation-not-allowed":
        return "طريقة تسجيل الدخول هذه غير مفعّلة في إعدادات الموقع.";
      case "auth/unauthorized-domain":
        return "نطاق الموقع غير مضاف إلى النطاقات المسموح بها في Firebase.";
      case "auth/popup-closed-by-user":
        return "تم إغلاق نافذة تسجيل الدخول قبل إكمال العملية.";
      case "auth/cancelled-popup-request":
        return "تم إلغاء طلب تسجيل الدخول. حاول مرة أخرى.";
      case "auth/account-exists-with-different-credential":
        return "هذا البريد مرتبط بطريقة تسجيل دخول أخرى. جرّب الدخول بالبريد وكلمة المرور.";
      case "auth/quota-exceeded":
        return "تم تجاوز حد إرسال رسائل التأكيد مؤقتاً. حاول لاحقاً.";
      case "auth/internal-error":
        return "حدث خطأ داخل خدمة الحسابات. حاول مرة أخرى بعد قليل.";
      case "auth/user-token-expired":
      case "auth/requires-recent-login":
        return "انتهت جلسة الحساب. سجّل الدخول مرة أخرى ثم حاول.";
      default:
        return code
          ? `تعذر إكمال العملية (${code}). حاول مرة أخرى لاحقاً.`
          : "حدث خطأ غير متوقع. الرجاء المحاولة لاحقاً.";
    }
  };

  const verificationActionSettings = {
    url: window.location.origin,
    handleCodeInApp: false,
  };

  // Keep verification panel synced if an unverified account reloads the page
  useEffect(() => {
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, (user) => {
      if (isUnverifiedPasswordUser(user)) {
        setVerificationPending(true);
        setPendingEmail(user?.email || "");
      }
    });
    return unsub;
  }, []);

  // Countdown timer for resending verification email
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // Complete Google Sign-In redirect flow on mobile browsers
  useEffect(() => {
    if (!auth) return;
    let active = true;
    getRedirectResult(auth)
      .then((result) => {
        if (!active || !result?.user) return;
        const displayName =
          result.user.displayName || result.user.email?.split("@")[0] || "مستخدم توازن";
        setVerificationPending(false);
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
    setSuccessMsg("");
    setEmailSuggestion(null);
    if (!auth) {
      setErrorMsg("خدمة الحسابات غير متاحة حالياً. جرّب الدخول كضيف أو حاول لاحقاً.");
      return;
    }
    setLoading(true);
    setLoadingMessage("جاري تسجيل الدخول بحساب Google...");
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const displayName =
        result.user.displayName || result.user.email?.split("@")[0] || "مستخدم توازن";
      setVerificationPending(false);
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

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setEmailSuggestion(null);

    const trimmedEmail = email.trim();

    if (isResettingPassword) {
      if (!auth) {
        setErrorMsg("خدمة الحسابات غير متاحة حالياً. حاول لاحقاً.");
        return;
      }
      if (!trimmedEmail) {
        setErrorMsg("اكتب بريدك الإلكتروني أولاً.");
        return;
      }
      setLoading(true);
      setLoadingMessage("جاري إرسال رابط استعادة كلمة المرور...");
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
      } catch (error: unknown) {
        const code = getFirebaseErrorCode(error);
        if (code === "auth/invalid-email" || code === "auth/too-many-requests" || code === "auth/network-request-failed") {
          setErrorMsg(getArabicErrorMessage(code));
          setLoading(false);
          return;
        }
      }
      setSuccessMsg("إذا كان هذا البريد مسجلاً لدينا، فستصلك رسالة استعادة كلمة المرور قريباً. افحص الوارد وSpam.");
      setIsResettingPassword(false);
      setLoading(false);
      return;
    }

    if (!auth) {
      setErrorMsg("خدمة الحسابات غير متاحة حالياً. جرّب الدخول كضيف أو حاول لاحقاً.");
      return;
    }
    if (!trimmedEmail || !password) {
      setErrorMsg("الرجاء ملء جميع الحقول.");
      return;
    }

    if (isRegistering) {
      const check = validateRegistrationEmail(trimmedEmail);
      if (!check.ok) {
        setErrorMsg(check.message);
        if (check.suggestion) setEmailSuggestion(check.suggestion);
        return;
      }
      if (password.length < 8) {
        setErrorMsg("كلمة المرور ضعيفة جداً. يجب أن تتكون من 8 أحرف على الأقل.");
        return;
      }
    }

    setLoading(true);
    setLoadingMessage(isRegistering ? "جاري إنشاء حسابك الجديد..." : "جاري التحقق من حسابك...");

    try {
      if (isRegistering) {
        const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        const displayName = emailName.trim() || trimmedEmail.split("@")[0];
        try {
          await updateProfile(userCredential.user, { displayName });
        } catch {
          console.warn("Unable to save the user's display name.");
        }
        try {
          await sendEmailVerification(userCredential.user, verificationActionSettings);
          setSuccessMsg("تم إنشاء الحساب وإرسال رابط التأكيد إلى بريدك الإلكتروني. افحص الوارد وSpam/Promotions.");
          setResendCooldown(60);
        } catch (verifyErr: unknown) {
          setErrorMsg(getArabicErrorMessage(getFirebaseErrorCode(verifyErr)));
        }
        setPendingEmail(trimmedEmail);
        setVerificationPending(true);
      } else {
        const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        if (userCredential.user.emailVerified) {
          setVerificationPending(false);
          onLoginSuccess(userCredential.user.displayName || trimmedEmail.split("@")[0], "email");
        } else {
          setPendingEmail(trimmedEmail);
          setVerificationPending(true);
          setErrorMsg("حسابك بانتظار تأكيد البريد الإلكتروني. افتح رابط التأكيد في بريدك أو اضغط إعادة الإرسال.");
        }
      }
    } catch (error: unknown) {
      const code = getFirebaseErrorCode(error);
      setErrorMsg(getArabicErrorMessage(code));
    } finally {
      setLoading(false);
    }
  };

  const handleVerificationCheck = async () => {
    if (!auth?.currentUser) return;
    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);
    setLoadingMessage("جاري التحقق من حالة البريد...");
    try {
      await reload(auth.currentUser);
      if (auth.currentUser.emailVerified) {
        setVerificationPending(false);
        onLoginSuccess(
          auth.currentUser.displayName || auth.currentUser.email?.split("@")[0] || "مستخدم توازن",
          "email"
        );
      } else {
        setErrorMsg("لم يتم تأكيد البريد بعد. افتح الرابط المرسل إلى بريدك ثم حاول مرة أخرى.");
      }
    } catch (error: unknown) {
      setErrorMsg(getArabicErrorMessage(getFirebaseErrorCode(error)));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth?.currentUser || resendCooldown > 0) return;
    setErrorMsg("");
    setSuccessMsg("");
    setLoading(true);
    setLoadingMessage("جاري إعادة إرسال رابط التأكيد...");
    try {
      await sendEmailVerification(auth.currentUser, verificationActionSettings);
      setSuccessMsg("تم إرسال رابط تأكيد جديد إلى بريدك الإلكتروني. افحص الوارد وSpam/Promotions.");
      setResendCooldown(60);
    } catch (error: unknown) {
      setErrorMsg(getArabicErrorMessage(getFirebaseErrorCode(error)));
    } finally {
      setLoading(false);
    }
  };

  const handleUseDifferentEmail = async () => {
    setErrorMsg("");
    setSuccessMsg("");
    setEmailSuggestion(null);
    if (auth?.currentUser) {
      try {
        await signOut(auth);
      } catch {}
    }
    setVerificationPending(false);
    setPendingEmail("");
    setResendCooldown(0);
  };

  const handleGuestLogin = () => {
    setEmailSuggestion(null);
    setVerificationPending(false);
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

      <div className="login-card-responsive login-card">
        <button
          onClick={onToggleTheme}
          className="login-theme-toggle emoji-accent"
          title={theme === "dark" ? "الوضع المضيء" : "الوضع الداكن"}
          aria-label={theme === "dark" ? "تفعيل الوضع المضيء" : "تفعيل الوضع الداكن"}
        >
          {theme === "dark" ? "☀️" : "🌙"}
        </button>

        <div className="login-logo-header">
          <div className="login-logo-icon emoji-accent">🌿</div>
          <h2 className="login-logo-title">توازن</h2>
          <p className="login-logo-subtitle">مساحتك الهادئة للسكينة وبناء الذات</p>
        </div>

        {loading ? (
          <div className="login-loading-container">
            <div className="login-spinner" />
            <p className="login-loading-text">{loadingMessage}</p>
          </div>
        ) : (
          <>
            {errorMsg && (
              <div className="login-error-alert" role="alert">
                <div>{errorMsg}</div>
                {emailSuggestion && (
                  <button
                    type="button"
                    className="login-suggestion-btn"
                    onClick={() => {
                      setEmail(emailSuggestion);
                      setEmailSuggestion(null);
                      setErrorMsg("");
                    }}
                  >
                    تصحيح إلى {emailSuggestion}
                  </button>
                )}
              </div>
            )}
            {successMsg && <div className="login-success-alert" role="status">{successMsg}</div>}

            {verificationPending ? (
              <div className="login-verification-panel">
                <div className="login-verification-icon">✉️</div>
                <h3>أكد بريدك الإلكتروني</h3>
                <p>
                  أرسلنا رابط التأكيد إلى{" "}
                  <strong dir="ltr">{pendingEmail || auth?.currentUser?.email || email}</strong>.
                  افتح صندوق الوارد (أو Spam / Promotions) واضغط على الرابط، ثم اضغط الزر بالأسفل.
                </p>
                <button type="button" onClick={handleVerificationCheck} className="login-submit-btn">
                  تحققت من البريد ✓
                </button>
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resendCooldown > 0}
                  className="login-toggle-link"
                  style={{ opacity: resendCooldown > 0 ? 0.55 : 1, cursor: resendCooldown > 0 ? "not-allowed" : "pointer" }}
                >
                  {resendCooldown > 0
                    ? `إعادة الإرسال بعد ${resendCooldown} ث`
                    : "إعادة إرسال رابط التأكيد"}
                </button>
                <button type="button" onClick={handleGoogleLogin} className="login-google-btn" style={{ marginTop: "6px" }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                  </svg>
                  <span>أو المتابعة فوراً بحساب Google</span>
                </button>
                <div className="login-links-row">
                  <button type="button" onClick={handleUseDifferentEmail} className="login-toggle-link">
                    استخدام بريد مختلف
                  </button>
                  <button type="button" onClick={handleGuestLogin} className="login-toggle-link">
                    الدخول كضيف مؤقتاً
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* ─── زر الضيف أولاً — أقل احتكاك للمستخدم الجديد ─── */}
                <button
                  type="button"
                  onClick={handleGuestLogin}
                  className="login-guest-btn"
                  style={{ marginBottom: "6px" }}
                >
                  🚀 ادخل الآن بدون تسجيل
                </button>
                <p
                  style={{
                    textAlign: "center",
                    fontSize: "11px",
                    color: "var(--text-muted)",
                    margin: "0 0 12px",
                    lineHeight: 1.6,
                  }}
                >
                  بياناتك محفوظة على جهازك • سجّل لاحقاً لمزامنة بياناتك على كل أجهزتك
                </p>

                {/* ─── تسجيل الدخول بحساب Google ─── */}
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="login-google-btn"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
                    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
                  </svg>
                  <span>المتابعة بحساب Google</span>
                </button>

                <div className="login-divider">
                  <span className="login-divider-line" />
                  <span className="login-divider-text">أو بالبريد الإلكتروني</span>
                  <span className="login-divider-line" />
                </div>

                {/* ─── نموذج البريد الإلكتروني ─── */}
                <form onSubmit={handleEmailSubmit} className="login-form">
                  {!isResettingPassword && isRegistering && (
                    <div className="login-input-group">
                      <label className="login-label" htmlFor="login-name">الاسم الشخصي</label>
                      <input
                        id="login-name"
                        type="text"
                        placeholder="أدخل اسمك الكريم"
                        value={emailName}
                        onChange={(e) => setEmailName(e.target.value)}
                        className="login-input"
                        autoComplete="name"
                        required
                      />
                    </div>
                  )}

                  <div className="login-input-group">
                    <label className="login-label" htmlFor="login-email">البريد الإلكتروني</label>
                    <input
                      id="login-email"
                      type="email"
                      dir="ltr"
                      placeholder="example@mail.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailSuggestion) setEmailSuggestion(null);
                      }}
                      className="login-input login-input-ltr"
                      autoComplete="email"
                      required
                    />
                  </div>

                  {!isResettingPassword && (
                    <div className="login-input-group">
                      <label className="login-label" htmlFor="login-password">كلمة المرور</label>
                      <div className="login-password-wrap">
                        <input
                          id="login-password"
                          type={showPassword ? "text" : "password"}
                          dir="ltr"
                          placeholder="••••••••"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="login-input login-input-ltr login-password-input"
                          autoComplete={isRegistering ? "new-password" : "current-password"}
                          minLength={isRegistering ? 8 : undefined}
                          required
                        />
                        <button
                          type="button"
                          className="login-password-toggle"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                          title={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
                        >
                          {showPassword ? "إخفاء" : "إظهار"}
                        </button>
                      </div>
                    </div>
                  )}

                  <button type="submit" className="login-submit-btn">
                    {isResettingPassword
                      ? "إرسال رابط الاستعادة"
                      : isRegistering
                      ? "إنشاء الحساب وإرسال التأكيد"
                      : "تسجيل الدخول"}
                  </button>

                  <div className="login-links-row">
                    <button
                      type="button"
                      onClick={() => {
                        setIsResettingPassword(!isResettingPassword);
                        setIsRegistering(false);
                        setErrorMsg("");
                        setSuccessMsg("");
                        setEmailSuggestion(null);
                      }}
                      className="login-toggle-link"
                    >
                      {isResettingPassword ? "العودة لتسجيل الدخول" : "نسيت كلمة المرور؟"}
                    </button>
                    {!isResettingPassword && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsRegistering(!isRegistering);
                          setErrorMsg("");
                          setSuccessMsg("");
                          setEmailSuggestion(null);
                        }}
                        className="login-toggle-link"
                      >
                        {isRegistering ? "لديك حساب بالفعل؟ سجل دخولك" : "ليس لديك حساب؟ أنشئ حساباً"}
                      </button>
                    )}
                  </div>
                </form>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};
