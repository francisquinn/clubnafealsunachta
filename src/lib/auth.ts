import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { promisify } from "util";
import type { AstroCookies } from "astro";
import jwt from "jsonwebtoken";
import { supabaseAdmin } from "./supabase";
import { getAvatarColor, getAvatarLetter } from "./avatarColor";
import { getDisplayName } from "./memberDisplay";
import { getAvatarDisplayUrl } from "./avatarTransform";
import { ONLINE_CHAPTER_SLUG } from "./chapterDefaults";

const scryptAsync = promisify(scrypt);

export const SESSION_DURATION_MS = 2_592_000_000;
export const SESSION_DURATION_STR = "30d";

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}

// stored is null for members who joined with Google (#250): no password matches.
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const colonIdx = stored.indexOf(":");
  if (colonIdx === -1) return false;
  const salt = stored.slice(0, colonIdx);
  const storedHash = stored.slice(colonIdx + 1);
  const hash = (await scryptAsync(password, salt, 64)) as Buffer;
  const storedBuffer = Buffer.from(storedHash, "hex");
  return hash.length === storedBuffer.length && timingSafeEqual(hash, storedBuffer);
}

export function createSessionToken(memberId: string, isAdmin: boolean, username: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign({ memberId, isAdmin, username }, secret, { expiresIn: SESSION_DURATION_STR });
}

const VERIFICATION_TOKEN_DURATION = "3d";

export function createVerificationToken(email: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign({ email, purpose: "verify-email" }, secret, { expiresIn: VERIFICATION_TOKEN_DURATION });
}

// The `purpose` claim keeps a session token from being replayed against the verify endpoint.
export function verifyVerificationToken(token: string): { email: string } | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as { email: string; purpose?: string };
    if (payload.purpose !== "verify-email") return null;
    return { email: payload.email };
  } catch {
    return null;
  }
}

// For the "send a new link" form on an expired link: the signature still
// proves which address the link was for, so the form can be prefilled.
export function readExpiredVerificationEmail(token: string): string | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret, { ignoreExpiration: true }) as { email: string; purpose?: string };
    return payload.purpose === "verify-email" ? payload.email : null;
  } catch {
    return null;
  }
}

const EMAIL_CHANGE_TOKEN_DURATION = "24h";

// #219: the link sent to a new address. It carries the address it replaces,
// so the confirm page only switches if the email hasn't changed since (which
// makes it single-use), and its issue time, so only the latest link a member
// asked for works (see confirmEmailChange).
export function createEmailChangeToken(memberId: string, oldEmail: string, newEmail: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign({ memberId, oldEmail, newEmail, purpose: "change-email" }, secret, { expiresIn: EMAIL_CHANGE_TOKEN_DURATION });
}

export function verifyEmailChangeToken(token: string): { memberId: string; oldEmail: string; newEmail: string; issuedAt: number } | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as { memberId?: string; oldEmail?: string; newEmail?: string; purpose?: string; iat?: number };
    if (payload.purpose !== "change-email" || !payload.memberId || !payload.oldEmail || !payload.newEmail || !payload.iat) return null;
    return { memberId: payload.memberId, oldEmail: payload.oldEmail, newEmail: payload.newEmail, issuedAt: payload.iat };
  } catch {
    return null;
  }
}

const DELETE_ACCOUNT_TOKEN_DURATION = "1h";

// #250: emailed to a member with no password to confirm deleting their account.
export function createDeleteAccountToken(memberId: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign({ memberId, purpose: "delete-account" }, secret, { expiresIn: DELETE_ACCOUNT_TOKEN_DURATION });
}

export function verifyDeleteAccountToken(token: string): { memberId: string; iat?: number } | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as { memberId?: string; purpose?: string; iat?: number };
    if (payload.purpose !== "delete-account" || !payload.memberId) return null;
    return { memberId: payload.memberId, iat: payload.iat };
  } catch {
    return null;
  }
}

const PASSWORD_RESET_TOKEN_DURATION = "1h";

// Ties a reset token to the password it was issued against: the token embeds
// a fingerprint of the current hash, so once the password changes (by this
// reset or any other route) every outstanding link stops verifying. Gives
// single-use links without a token table. The fingerprint is a truncated
// SHA-256 of the hash, so the token doesn't leak the (salted) hash itself.
// A member with no password fingerprints as the empty string, so their link
// stops working once they set one.
function passwordFingerprint(passwordHash: string | null): string {
  return createHash("sha256").update(passwordHash ?? "").digest("hex").slice(0, 16);
}

export function createPasswordResetToken(memberId: string, passwordHash: string | null): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not set");
  return jwt.sign(
    { memberId, fp: passwordFingerprint(passwordHash), purpose: "reset-password" },
    secret,
    { expiresIn: PASSWORD_RESET_TOKEN_DURATION },
  );
}

// Signature/expiry/purpose only - the caller still has to load the member and
// pass their current hash to isPasswordResetTokenCurrent before trusting it.
export function verifyPasswordResetToken(token: string): { memberId: string; fp: string } | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as { memberId?: string; fp?: string; purpose?: string };
    if (payload.purpose !== "reset-password" || !payload.memberId || !payload.fp) return null;
    return { memberId: payload.memberId, fp: payload.fp };
  } catch {
    return null;
  }
}

export function isPasswordResetTokenCurrent(fp: string, passwordHash: string | null): boolean {
  return fp === passwordFingerprint(passwordHash);
}

export function getSessionToken(request: Request): string | undefined {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.match(/(?:^|;\s*)session=([^;]+)/)?.[1];
}

export type SessionPayload = { memberId: string; isAdmin: boolean; username: string; iat?: number };

// Signature/expiry only. Anything that gates access should use verifySession
// (or requireAdmin), which also checks the member hasn't revoked sessions.
export function verifySessionToken(token: string): SessionPayload | null {
  const secret = process.env.JWT_SECRET;
  if (!secret) return null;
  try {
    const payload = jwt.verify(token, secret) as { memberId?: string; isAdmin: boolean; username?: string; iat?: number };
    if (!payload.memberId || !payload.username) return null;
    return payload as SessionPayload;
  } catch {
    return null;
  }
}

// PostgREST reports ".single() matched no rows" as PGRST116 - a definitive
// "no such member", as opposed to the lookup itself failing (network blip,
// Netlify cold start, upstream 5xx). Only the latter is transient.
const NO_ROWS_CODE = "PGRST116";

export function isTransientLookupError(error: { code?: string } | null | undefined): boolean {
  return !!error && error.code !== NO_ROWS_CODE;
}

const LOOKUP_RETRY_DELAY_MS = 150;

// Runs a member lookup, retrying once if it failed for a transient reason, so
// a single Supabase hiccup doesn't read as "member gone" and bounce a valid
// session to /login (#128). Still fails closed: if the retry also errors,
// callers see the error (data is null) and deny access - only a definitive
// answer from the database ever grants it. Thrown network errors are
// normalised into the same { data: null, error } shape.
export async function lookupWithRetry<R extends { data: unknown; error: { code?: string; message?: string } | null }>(
  run: () => PromiseLike<R>,
  label: string,
): Promise<R> {
  const attempt = async (): Promise<R> => {
    try {
      return await run();
    } catch (e) {
      return { data: null, error: { code: "LOOKUP_THREW", message: String(e) } } as unknown as R;
    }
  };
  // Logged so a "keeps logging me out" report (#128) can be matched against the
  // function logs: how often lookups fail, with which code, and whether the
  // retry recovered. Only the label and the error code/message - no member data.
  const logFailure = (result: R, tryNo: number) =>
    console.error(`[auth] ${label} lookup failed (try ${tryNo}/2): ${result.error?.code ?? "?"} ${result.error?.message ?? ""}`);

  const first = await attempt();
  if (!isTransientLookupError(first.error)) return first;
  logFailure(first, 1);
  await new Promise((resolve) => setTimeout(resolve, LOOKUP_RETRY_DELAY_MS));
  const second = await attempt();
  if (isTransientLookupError(second.error)) logFailure(second, 2);
  return second;
}

// A session issued before the member's sessions_valid_after cutoff has been
// revoked. JWT iat is whole seconds, so compare against the cutoff truncated
// to the second - a session issued in the same second as the cutoff (i.e. the
// login straight after a reset) stays valid.
export function isSessionRevoked(iat: number | undefined, sessionsValidAfter: string | null | undefined): boolean {
  if (!sessionsValidAfter) return false;
  if (iat === undefined) return true;
  return iat < Math.floor(new Date(sessionsValidAfter).getTime() / 1000);
}

// Full session check for anything that gates access: a valid signature isn't
// enough, the member must still exist and not have revoked sessions issued
// before now (see sessions_valid_after). Fails closed - no Supabase client or
// no matching member means no session.
export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  const payload = token ? verifySessionToken(token) : null;
  if (!payload || !supabaseAdmin) return null;

  const { data: member } = await lookupWithRetry(() =>
    supabaseAdmin!.from("members").select("sessions_valid_after").eq("id", payload.memberId).single(),
    "verifySession members",
  );
  if (!member || isSessionRevoked(payload.iat, member.sessions_valid_after)) return null;
  return payload;
}

// A member's admin scope: a super admin (members.is_admin) manages every
// chapter, so chapterIds is meaningless for them and left empty - callers must
// check isSuperAdmin first. A non-super admin's scope is exactly the chapters
// in chapter_admins; empty means they hold no admin rights over any chapter (e.g.
// admin status was fully revoked, or - shouldn't happen once #37 ships with
// no self-serve grant path - a member row with no super-admin flag and no
// chapter_admins rows at all).
// onlineUnavailable (#177): the Online chapter lookup failed, so Online is
// missing from chapterIds for now — see getAdminScope.
export type AdminScope = { memberId: string; isSuperAdmin: boolean; chapterIds: number[]; onlineUnavailable?: true };

// Resolves a member's full admin scope: super-admin status plus, if not a
// super admin, the specific chapters they administer via chapter_admins. The
// token's own isAdmin claim is fine for cosmetic reads (e.g. showing/hiding
// a nav link) but anything that actually GATES access should call this
// instead: it checks live, so revoking rights takes effect on the very next
// request instead of waiting out the token's 30-day expiry. Fails closed - a
// missing Supabase client, a query error, or no matching row (memberId
// always comes from a verified token, but data can still be deleted or
// misconfigured) all resolve to no rights at all. The one exception is the
// Online chapter lookup (#177), which only drops Online, flagged as
// onlineUnavailable.
//
// When the caller is resolving scope for a session (requireAdmin), pass its
// iat: the same members row also carries sessions_valid_after, so a revoked
// session resolves to no rights without a second lookup of the same row.
export async function getAdminScope(memberId: string, session?: { iat?: number }): Promise<AdminScope> {
  const none = { memberId, isSuperAdmin: false, chapterIds: [] };
  if (!supabaseAdmin) return none;

  const { data: member } = await lookupWithRetry(() =>
    supabaseAdmin!.from("members").select("is_admin, sessions_valid_after").eq("id", memberId).single(),
    "getAdminScope members",
  );
  if (!member) return none;
  if (session && isSessionRevoked(session.iat, member.sessions_valid_after)) return none;
  if (member.is_admin) return { memberId, isSuperAdmin: true, chapterIds: [] };

  const { data: chapterAdmins } = await lookupWithRetry(() =>
    supabaseAdmin!.from("chapter_admins").select("chapter_id").eq("member_id", memberId),
    "getAdminScope chapter_admins",
  );
  const chapterIds = (chapterAdmins ?? []).map((row) => row.chapter_id);
  if (chapterIds.length === 0) return { memberId, isSuperAdmin: false, chapterIds };

  // #177: every chapter admin can run online events, so the Online chapter is
  // in every chapter admin's scope without needing its own chapter_admins row. A
  // failed lookup leaves Online out but flags it (onlineUnavailable), so the
  // event actions can report the real error instead of a baffling "not an
  // admin of that chapter", while the rest of admin keeps working. A missing row
  // (migration not run yet) just leaves it out.
  const { data: onlineChapter, error: onlineChapterError } = await lookupWithRetry(() =>
    supabaseAdmin!.from("chapters").select("id").eq("slug", ONLINE_CHAPTER_SLUG).maybeSingle(),
    "getAdminScope online chapter",
  );
  if (onlineChapterError) return { memberId, isSuperAdmin: false, chapterIds, onlineUnavailable: true };
  if (onlineChapter && !chapterIds.includes(onlineChapter.id)) chapterIds.push(onlineChapter.id);
  return { memberId, isSuperAdmin: false, chapterIds };
}

// Single admin-gate check shared by middleware and every admin-only action.
// Extracts and verifies the session cookie, then resolves the caller's full
// admin scope (super admin, or the specific chapters they administer) live via
// getAdminScope. Returns the scope when authorized (super admin, or admin of
// at least one chapter), null otherwise - callers decide how to respond
// (redirect vs. throw ActionError). Actions that need to enforce per-chapter
// scoping (not just "is this member an admin at all") should read
// isSuperAdmin/chapterIds off the returned scope directly.
export async function requireAdmin(request: Request): Promise<AdminScope | null> {
  const token = getSessionToken(request);
  const payload = token ? verifySessionToken(token) : null;
  if (!payload) return null;

  const scope = await getAdminScope(payload.memberId, payload);
  if (!scope.isSuperAdmin && scope.chapterIds.length === 0) return null;
  return scope;
}

// A non-super admin may only touch chapters they administer. Shared by every place
// that gates access to one specific chapter (an existing venue/event's chapter, a
// submitted event_chapter_id/new-venue chapter_id, an event about to be viewed or
// edited) so the rule can't drift between call sites. A plain predicate
// rather than a throw - callers fail however fits their context (an
// ActionError in a server action, a redirect on an Astro page).
export function isChapterInScope(admin: AdminScope, chapter_id: number): boolean {
  return admin.isSuperAdmin || admin.chapterIds.includes(chapter_id);
}

// Narrows any Supabase query builder to a super admin's full access, or a
// chapter-scoped admin's own chapters via the given column - the one "scope this
// list to the caller's chapters" shape shared by getChapters/getVenues/the admin
// events list, instead of each repeating the isSuperAdmin branch itself.
// Q is left unconstrained (not `Q extends {in(...): Q}`) and the `.in` call
// is asserted locally instead - constraining Q directly against Supabase's
// real builder type sends TS's inference into an infinite loop (ts(2589)).
export function scopeToAdminChapters<Q>(query: Q, admin: AdminScope, column: string): Q {
  if (admin.isSuperAdmin) return query;
  return (query as unknown as { in(column: string, values: number[]): Q }).in(column, admin.chapterIds);
}

// Safari (unlike Chrome) refuses to store cookies marked Secure over plain HTTP,
// even for localhost, so drop the flag outside of production.
export const SECURE_COOKIE = import.meta.env.PROD ? "Secure; " : "";

// Non-HttpOnly hint cookie so the client can render the logged-in state on first paint
// instead of flashing "Login" while /api/me confirms the real (HttpOnly) session cookie.
export function loggedInHintCookie(): string {
  const maxAge = Math.floor(SESSION_DURATION_MS / 1000);
  return `cnf_logged_in=1; ${SECURE_COOKIE}SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

export function clearedLoggedInHintCookie(): string {
  return `cnf_logged_in=; ${SECURE_COOKIE}SameSite=Strict; Path=/; Max-Age=0`;
}

export interface AvatarHintMember {
  id: string;
  username: string;
  full_name: string | null;
  display_full_name: boolean;
  avatar_url: string | null;
}

const AVATAR_HINT_COOKIE = "cnf_avatar_hint";

// Sibling to the logged-in hint above, for the same reason: pages using
// BaseLayout/AdminLayout are statically prerendered, so they can't read a
// per-request cookie server-side — only a synchronous inline script reading
// document.cookie before AccountMenu (a client:load React island) hydrates
// can avoid a skeleton-then-real-avatar flash on every single page load.
// Carries the *result* of getAvatarColor/getDisplayName/getAvatarDisplayUrl,
// not the raw member, so that inline script (see AvatarHintScript.astro)
// doesn't need to duplicate any of lib/avatarColor.ts's hash algorithm or
// lib/avatarTransform.ts's URL rewrite in vanilla JS. AccountMenu's toggle
// is always "sm" sized, so that's the one size baked in here.
function avatarHintValue(member: AvatarHintMember): string {
  const letter = getAvatarLetter(getDisplayName(member));
  const color = getAvatarColor(member.id);
  const url = member.avatar_url ? getAvatarDisplayUrl(member.avatar_url, "sm") : null;
  return JSON.stringify({ l: letter, c: color, u: url });
}

export function avatarHintCookie(member: AvatarHintMember): string {
  const maxAge = Math.floor(SESSION_DURATION_MS / 1000);
  return `${AVATAR_HINT_COOKIE}=${encodeURIComponent(avatarHintValue(member))}; ${SECURE_COOKIE}SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

export function clearedAvatarHintCookie(): string {
  return `${AVATAR_HINT_COOKIE}=; ${SECURE_COOKIE}SameSite=Strict; Path=/; Max-Age=0`;
}

// Re-signs and re-sets the session cookie with a fresh token — needed
// whenever a claim baked into it (currently just `username`) changes, so
// the 30-day-old cookie doesn't keep serving a stale value until the next
// login. Same cookie the login route sets via a raw Set-Cookie header;
// Astro Actions use the cookies helper instead since it encodes the value.
export function setSessionCookie(cookies: AstroCookies, token: string): void {
  cookies.set("session", token, {
    httpOnly: true,
    secure: import.meta.env.PROD,
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  });
}

// Astro Actions use the cookies helper (which encodes the value itself)
// rather than building a raw Set-Cookie header string.
export function setAvatarHintCookie(cookies: AstroCookies, member: AvatarHintMember): void {
  cookies.set(AVATAR_HINT_COOKIE, avatarHintValue(member), {
    httpOnly: false,
    secure: import.meta.env.PROD,
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  });
}
