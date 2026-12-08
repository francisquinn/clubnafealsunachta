import { createHash, randomBytes } from "crypto";
import jwt from "jsonwebtoken";
import { SECURE_COOKIE } from "./auth";

// #250: Google's OAuth code flow, issuing our own session afterwards.
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SITE_ORIGIN = "https://clubnafealsunachta.com";

export const STATE_COOKIE = "cnf_google_state";
export const PENDING_COOKIE = "cnf_google_pending";
const TTL_SECONDS = 10 * 60;

const env = (name: string): string | undefined => process.env[name] ?? import.meta.env?.[name];

export function googleCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function redirectUri(requestUrl: URL): string {
  const origin = import.meta.env.PROD ? SITE_ORIGIN : requestUrl.origin;
  return `${origin}/api/auth/google/callback`;
}

function sign(payload: object): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign(payload, secret, { expiresIn: TTL_SECONDS });
}

function verify<T extends { purpose?: string }>(token: string | undefined, purpose: string): T | null {
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;
  try {
    const payload = jwt.verify(token, secret) as T;
    return payload.purpose === purpose ? payload : null;
  } catch {
    return null;
  }
}

export interface OAuthState { purpose?: string; state: string; nonce: string; verifier: string }

export function startAuthorization(clientId: string, uri: string): { url: string; stateToken: string } {
  const random = () => randomBytes(32).toString("base64url");
  const state = random();
  const nonce = random();
  const verifier = random();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: uri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: `${AUTH_URL}?${params}`, stateToken: sign({ state, nonce, verifier, purpose: "google-state" }) };
}

export const readState = (token: string | undefined) => verify<OAuthState>(token, "google-state");

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string;
  // Google runs this mailbox (Gmail or Workspace), so its word on who owns
  // the address can be trusted for linking.
  authoritative: boolean;
  // The profile photo's URL, copied into our own storage for a new member.
  picture?: string;
}

// The ID token comes straight from Google's token endpoint over TLS in answer
// to our client secret, so its claims are checked but not its signature (as
// OpenID Connect Core 3.1.3.7 allows).
export function readIdToken(idToken: string, clientId: string, nonce: string): GoogleIdentity | null {
  const claims = jwt.decode(idToken) as Record<string, unknown> | null;
  if (!claims) return null;
  if (claims.iss !== "https://accounts.google.com" && claims.iss !== "accounts.google.com") return null;
  if (claims.aud !== clientId || claims.nonce !== nonce) return null;
  if (typeof claims.exp !== "number" || claims.exp * 1000 < Date.now()) return null;
  if (typeof claims.sub !== "string" || typeof claims.email !== "string" || claims.email_verified !== true) return null;
  const email = claims.email.toLowerCase();
  return {
    sub: claims.sub,
    email,
    name: typeof claims.name === "string" ? claims.name : "",
    authoritative: email.endsWith("@gmail.com") || typeof claims.hd === "string",
    picture: typeof claims.picture === "string" ? claims.picture : undefined,
  };
}

export async function exchangeCode(code: string, verifier: string, nonce: string, uri: string): Promise<GoogleIdentity | null> {
  const credentials = googleCredentials();
  if (!credentials) return null;
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: uri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) {
    const { error, error_description } = (await response.json().catch(() => ({}))) as { error?: string; error_description?: string };
    console.error(`Google token endpoint said ${response.status}: ${error ?? "unknown"} ${error_description ?? ""}`.trim());
    return null;
  }
  const { id_token } = (await response.json()) as { id_token?: string };
  const identity = id_token ? readIdToken(id_token, credentials.clientId, nonce) : null;
  if (!identity) console.error("Google sign-in: the ID token was missing or failed its checks (issuer, audience, nonce, expiry or verified email)");
  return identity;
}

// A Google identity waiting on a username (new member) or on the password of
// the account with its address (link).
export interface Pending { purpose?: string; sub: string; email: string; name: string; picture?: string }

export const createPending = (kind: "signup" | "link", { sub, email, name, picture }: GoogleIdentity) =>
  sign({ sub, email, name, picture, purpose: `google-${kind}` });

export const readPending = (kind: "signup" | "link", token: string | undefined) =>
  verify<Pending>(token, `google-${kind}`);

export function suggestUsername(name: string): string {
  const first = name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().split(/\s+/)[0] ?? "";
  const cleaned = first.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20);
  return cleaned.length >= 3 ? cleaned : "";
}

export function flowCookie(name: string, value: string, sameSite: "Lax" | "Strict"): string {
  return `${name}=${value}; HttpOnly; ${SECURE_COOKIE}SameSite=${sameSite}; Path=/; Max-Age=${value ? TTL_SECONDS : 0}`;
}
