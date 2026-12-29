const COMMON_DOMAIN_TYPOS: Record<string, string> = {
  "gmal.com": "gmail.com",
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotamil.com": "hotmail.com",
  "hotmail.con": "hotmail.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outlook.con": "outlook.com",
  "yaho.com": "yahoo.com",
  "yahoo.con": "yahoo.com",
  "yhoo.com": "yahoo.com",
  "icoud.com": "icloud.com",
  "iclod.com": "icloud.com",
  "live.con": "live.com",
};

const DISPOSABLE_DOMAINS = new Set<string>([
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "10minutemail.com",
  "10minutemail.net",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "sharklasers.com",
  "mailinator.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.net",
  "fakeinbox.com",
  "getnada.com",
  "nada.email",
  "maildrop.cc",
  "dispostable.com",
  "mohmal.com",
  "tempail.com",
  "mailnesia.com",
  "mintemail.com",
  "mytemp.email",
  "emailondeck.com",
  "burnermail.io",
  "inboxkitten.com",
]);

export type EmailValidationResult =
  | { ok: true; normalized: string }
  | {
      ok: false;
      reason: "invalid_format" | "typo" | "disposable";
      message: string;
      suggestion?: string;
    };

function isDisposableDomain(domain: string): boolean {
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  for (const blocked of DISPOSABLE_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

export function validateRegistrationEmail(rawEmail: string): EmailValidationResult {
  const normalized = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized)) {
    return {
      ok: false,
      reason: "invalid_format",
      message: "البريد الإلكتروني المدخل غير صحيح.",
    };
  }

  const atIndex = normalized.lastIndexOf("@");
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);

  const correctedDomain = COMMON_DOMAIN_TYPOS[domain];
  if (correctedDomain) {
    const suggestion = `${local}@${correctedDomain}`;
    return {
      ok: false,
      reason: "typo",
      message: `يبدو أن هناك خطأ إملائياً في نطاق البريد. هل تقصد ${suggestion}؟`,
      suggestion,
    };
  }

  if (isDisposableDomain(domain)) {
    return {
      ok: false,
      reason: "disposable",
      message: "غير مسموح بالتسجيل ببريد إلكتروني مؤقت أو وهمي. استخدم بريدك الحقيقي أو حساب Google.",
    };
  }

  return { ok: true, normalized };
}
