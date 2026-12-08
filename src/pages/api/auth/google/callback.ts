import type { APIRoute } from "astro";
import {
  SECURE_COOKIE,
  SESSION_DURATION_MS,
  avatarHintCookie,
  createSessionToken,
  loggedInHintCookie,
} from "../../../../lib/auth";
import {
  PENDING_COOKIE,
  STATE_COOKIE,
  createPending,
  exchangeCode,
  flowCookie,
  readState,
  redirectUri,
} from "../../../../lib/googleAuth";
import { resolveGoogleSignIn } from "../../../../lib/googleSignIn";

export const prerender = false;

// A page that moves on by itself, not a 302: a redirect would still count as
// coming from Google, and our SameSite=Strict cookies wouldn't be sent.
function moveTo(path: string, cookies: string[]): Response {
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  for (const cookie of [flowCookie(STATE_COOKIE, "", "Lax"), ...cookies]) headers.append("Set-Cookie", cookie);
  return new Response(
    `<!doctype html><meta http-equiv="refresh" content="0;url=${path}"><title>Signing in…</title><p><a href="${path}">Continue</a></p>`,
    { headers },
  );
}

export const GET: APIRoute = async ({ request, url }) => {
  const fail = (reason: string) => moveTo(`/google-signin?error=${reason}`, []);
  const cookie = request.headers.get("cookie") ?? "";
  const saved = readState(cookie.match(new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([^;]+)`))?.[1]);
  const code = url.searchParams.get("code");
  if (!saved || !code || url.searchParams.get("state") !== saved.state) return fail("failed");

  let identity;
  try {
    identity = await exchangeCode(code, saved.verifier, saved.nonce, redirectUri(url));
  } catch (error) {
    console.error("Google token exchange failed:", error);
    return fail("failed");
  }
  if (!identity) return fail("failed");

  const result = await resolveGoogleSignIn(identity);
  if (result.kind === "error") return fail(result.reason);
  if (result.kind !== "session") {
    return moveTo(`/google-signin?step=${result.kind}`, [
      flowCookie(PENDING_COOKIE, createPending(result.kind, identity), "Strict"),
    ]);
  }

  const { member } = result;
  const token = createSessionToken(member.id, member.is_admin, member.username);
  const maxAge = Math.floor(SESSION_DURATION_MS / 1000);
  return moveTo("/profile", [
    `session=${token}; HttpOnly; ${SECURE_COOKIE}SameSite=Strict; Path=/; Max-Age=${maxAge}`,
    loggedInHintCookie(),
    avatarHintCookie(member),
  ]);
};
