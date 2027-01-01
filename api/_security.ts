import crypto from "node:crypto";

const FIREBASE_PROJECT_ID = "tawazan-1ec87";
const FIREBASE_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

const PRODUCTION_ALLOWED_ORIGINS = new Set<string>([
  "https://tawazan.tech",
  "https://www.tawazan.tech",
  "https://tawazon-iota.vercel.app",
]);

const DEV_ALLOWED_ORIGINS = new Set<string>([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

const RATE_LIMIT_SALT =
  process.env.RATE_LIMIT_SALT || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || "tawazan-rl-v1";

// ─── CORS ────────────────────────────────────────────────────────────────────
export function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  if (PRODUCTION_ALLOWED_ORIGINS.has(origin)) return true;
  if (process.env.VERCEL_ENV !== "production" && DEV_ALLOWED_ORIGINS.has(origin)) {
    return true;
  }
  return false;
}

export function applyCors(
  req: any,
  res: any,
  allowedHeaders: string
): { allowed: boolean; origin: string } {
  const rawOrigin = req?.headers?.origin;
  const origin = typeof rawOrigin === "string" ? rawOrigin.trim() : "";

  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", allowedHeaders);
  res.setHeader("Access-Control-Max-Age", "600");

  if (!origin) {
    return { allowed: true, origin: "" };
  }

  if (isAllowedOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    return { allowed: true, origin };
  }

  return { allowed: false, origin };
}

// ─── Client IP Hashing (never log raw IPs) ──────────────────────────────────
export function getClientIp(req: any): string {
  const xff = req?.headers?.["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  const realIp = req?.headers?.["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }
  return String(req?.socket?.remoteAddress || "unknown");
}

export function hashIp(ip: string): string {
  return crypto
    .createHash("sha256")
    .update(`${RATE_LIMIT_SALT}:${ip}`)
    .digest("hex")
    .slice(0, 16);
}

// ─── In-function Sliding-Window Rate Limiter ────────────────────────────────
interface BucketEntry {
  timestamps: number[];
}

const rateBuckets = new Map<string, BucketEntry>();
const MAX_BUCKETS = 10000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (rateBuckets.size > MAX_BUCKETS) {
    for (const [k, entry] of rateBuckets.entries()) {
      const recent = entry.timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        rateBuckets.delete(k);
      } else {
        entry.timestamps = recent;
      }
    }
  }

  let entry = rateBuckets.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    rateBuckets.set(key, entry);
  }

  entry.timestamps = entry.timestamps.filter((t) => t > cutoff);

  if (entry.timestamps.length >= limit) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  entry.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, limit - entry.timestamps.length),
    retryAfterSec: 0,
  };
}

// ─── Firebase ID Token Verification (RS256 via Google Public X.509 Certs) ────
let cachedCerts: Record<string, string> | null = null;
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < certsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error("Failed to fetch Firebase public certificates");
  }

  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 3600;

  const certs = (await res.json()) as Record<string, string>;
  cachedCerts = certs;
  certsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

export type AuthResult =
  | { status: "authenticated"; uid: string; emailVerified: boolean }
  | { status: "anonymous" }
  | { status: "invalid" };

export async function verifyRequestAuth(req: any): Promise<AuthResult> {
  const authHeader = req?.headers?.authorization;
  if (typeof authHeader !== "string" || !authHeader.trim()) {
    return { status: "anonymous" };
  }

  if (!authHeader.startsWith("Bearer ")) {
    return { status: "invalid" };
  }

  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { status: "invalid" };
  }

  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8"));
    if (header?.alg !== "RS256" || typeof header?.kid !== "string") {
      return { status: "invalid" };
    }

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) {
      return { status: "invalid" };
    }

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = base64UrlDecode(sigB64);
    if (!verifier.verify(cert, signature)) {
      return { status: "invalid" };
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1000);

    if (payload?.aud !== FIREBASE_PROJECT_ID) return { status: "invalid" };
    if (payload?.iss !== FIREBASE_ISSUER) return { status: "invalid" };
    if (typeof payload?.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) {
      return { status: "invalid" };
    }
    if (typeof payload?.exp !== "number" || payload.exp <= nowSec) return { status: "invalid" };
    if (typeof payload?.iat !== "number" || payload.iat > nowSec + 300) return { status: "invalid" };

    return {
      status: "authenticated",
      uid: payload.sub,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return { status: "invalid" };
  }
}

// ─── Audio Magic-Byte Signature Validator ───────────────────────────────────
export function isValidWavOrWebm(buf: Buffer): { valid: boolean; ext: "wav" | "webm" | null } {
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WAVE"
  ) {
    return { valid: true, ext: "wav" };
  }

  if (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  ) {
    return { valid: true, ext: "webm" };
  }

  return { valid: false, ext: null };
}

// ─── Structured Non-PII Security Event Logging (Vercel Logs) ────────────────
export interface SecurityLogEvent {
  route: string;
  status: number;
  ipHash: string;
  authenticated: boolean;
  bytes?: number;
  reason?: string;
}

export function logSecurityEvent(event: SecurityLogEvent): void {
  const payload = {
    level: event.status >= 400 ? "warn" : "info",
    type: "security_event",
    timestamp: new Date().toISOString(),
    route: event.route,
    status: event.status,
    ipHash: event.ipHash,
    authenticated: event.authenticated,
    ...(typeof event.bytes === "number" ? { bytes: event.bytes } : {}),
    ...(event.reason ? { reason: event.reason } : {}),
  };
  if (event.status >= 400) {
    console.warn(JSON.stringify(payload));
  } else {
    console.info(JSON.stringify(payload));
  }
}
