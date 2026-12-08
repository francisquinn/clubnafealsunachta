import type { GoogleIdentity } from "./googleAuth";
import { supabaseAdmin } from "./supabase";

export interface SignInMember {
  id: string;
  is_admin: boolean;
  username: string;
  full_name: string | null;
  display_full_name: boolean;
  avatar_url: string | null;
}

export const SIGN_IN_FIELDS = "id, is_admin, username, full_name, display_full_name, avatar_url";

export type SignInResult =
  | { kind: "session"; member: SignInMember }
  | { kind: "signup" }
  | { kind: "link" }
  | { kind: "error"; reason: "unconfirmed" | "other-google" | "failed" };

// #250: what a verified Google identity gets. Once linked, only the Google ID
// is matched; the email is used just to make the first link.
export async function resolveGoogleSignIn(identity: GoogleIdentity): Promise<SignInResult> {
  const failed: SignInResult = { kind: "error", reason: "failed" };
  if (!supabaseAdmin) return failed;

  const bySub = await supabaseAdmin.from("members").select(SIGN_IN_FIELDS).eq("google_sub", identity.sub).maybeSingle();
  if (bySub.error) return failed;
  if (bySub.data) return { kind: "session", member: bySub.data as SignInMember };

  const byEmail = await supabaseAdmin
    .from("members")
    .select(`${SIGN_IN_FIELDS}, google_sub, email_verified_at`)
    .eq("email", identity.email)
    .maybeSingle();
  if (byEmail.error) return failed;
  const member = byEmail.data;
  if (!member) return { kind: "signup" };
  // The address now belongs to a different Google account than the linked one.
  if (member.google_sub) return { kind: "error", reason: "other-google" };
  if (!identity.authoritative) {
    return member.email_verified_at ? { kind: "link" } : { kind: "error", reason: "unconfirmed" };
  }

  // Nobody proved they own a never-confirmed account, so whoever made it must
  // not keep a way in: drop its password and sessions.
  const now = new Date().toISOString();
  const change = member.email_verified_at
    ? { google_sub: identity.sub }
    : { google_sub: identity.sub, email_verified_at: now, password_hash: null, sessions_valid_after: now };
  const linked = await supabaseAdmin
    .from("members")
    .update(change)
    .eq("id", member.id)
    .eq("email", identity.email)
    .is("google_sub", null)
    .select(SIGN_IN_FIELDS);
  const row = linked.data?.[0];
  return linked.error || !row ? failed : { kind: "session", member: row as SignInMember };
}
