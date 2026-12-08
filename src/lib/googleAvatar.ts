import { supabaseAdmin } from "./supabase";
import { AVATAR_STORED_SIZE } from "./avatarTransform";
import { sniffImageType } from "./imageType";

const AVATARS_BUCKET = "avatars";
const MAX_BYTES = 5 * 1024 * 1024; // same cap as a member's own upload
// Runs inside the sign-up request, so it must stay well under a serverless
// function's time limit: a missing photo is better than a failed sign-up.
const FETCH_TIMEOUT_MS = 3_000;

// #250: Google serves profile photos from lhN.googleusercontent.com. Anything
// else is ignored, so a crafted claim can't make the server fetch other hosts.
export function googlePhotoUrl(picture: string | undefined): string | null {
  if (!picture) return null;
  let url: URL;
  try {
    url = new URL(picture);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^lh\d+\.googleusercontent\.com$/.test(url.hostname)) return null;
  // The URL ends in a size, usually "=s96-c": ask for the size we store.
  url.pathname = url.pathname.replace(/=s\d+(-c)?$/, `=s${AVATAR_STORED_SIZE}-c`);
  return url.toString();
}

// Copies a new member's Google photo into our own storage, like an uploaded
// avatar (keyed by member id), so pages never load images from Google.
// Best-effort: returns the new avatar URL, or null if anything goes wrong.
export async function copyGoogleAvatar(memberId: string, picture: string | undefined): Promise<string | null> {
  const source = googlePhotoUrl(picture);
  if (!source || !supabaseAdmin) return null;
  try {
    const response = await fetch(source, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "error" });
    if (!response.ok) return null;
    // Refuse an oversized photo before reading it, not just after.
    if (Number(response.headers.get("content-length")) > MAX_BYTES) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    const contentType = sniffImageType(bytes);
    if (!contentType) return null;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(AVATARS_BUCKET)
      .upload(memberId, bytes, { upsert: true, contentType });
    if (uploadError) {
      console.error("Storing the Google profile photo failed:", uploadError.message);
      return null;
    }

    const { publicUrl } = supabaseAdmin.storage.from(AVATARS_BUCKET).getPublicUrl(memberId).data;
    const { error: updateError } = await supabaseAdmin.from("members").update({ avatar_url: publicUrl }).eq("id", memberId);
    if (updateError) {
      // The file is publicly readable but nothing points at it, so account
      // deletion would never remove it: take it back out now.
      console.error("Saving the Google profile photo failed:", updateError.message);
      await supabaseAdmin.storage.from(AVATARS_BUCKET).remove([memberId]);
      return null;
    }
    return publicUrl;
  } catch (error) {
    console.error("Copying the Google profile photo failed:", error);
    return null;
  }
}
