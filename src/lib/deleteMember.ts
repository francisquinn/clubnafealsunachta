import { ActionError } from 'astro:actions';
import type { AstroCookies } from 'astro';
import { supabaseAdmin } from './supabase';
import { triggerNetlifyBuild } from './netlifyBuildHook';

const AVATARS_BUCKET = 'avatars';

// Deletes a member who has already proved who they are, by password (#210) or
// by an emailed link (#250).
export async function deleteMember(
  memberId: string,
  member: { password_hash: string | null; is_admin: boolean; avatar_url: string | null },
): Promise<void> {
  if (!supabaseAdmin) {
    throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
  }

  // Without another super admin nobody could manage the site or grant
  // admin rights again.
  if (member.is_admin) {
    const { count, error } = await supabaseAdmin
      .from('members')
      .select('id', { count: 'exact', head: true })
      .eq('is_admin', true)
      .neq('id', memberId);
    if (error) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to delete account' });
    }
    if (!count) {
      throw new ActionError({
        code: 'FORBIDDEN',
        message: "You're the only site admin. Make someone else an admin before deleting your account.",
      });
    }
  }

  // Posts and events bake the author into static pages, so only those
  // need a rebuild to show "Former member".
  const [posts, events] = await Promise.all([
    supabaseAdmin.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', memberId),
    supabaseAdmin.from('events').select('id', { count: 'exact', head: true }).eq('created_by', memberId),
  ]);
  // A failed count rebuilds anyway rather than leaving a stale author up.
  const authoredContent = Boolean(posts.error || events.error || posts.count || events.count);

  // The photo goes first: if it can't be removed, nothing is deleted and
  // the member can retry, rather than the account going while the photo
  // stays public.
  if (member.avatar_url) {
    const { error: removeError } = await supabaseAdmin.storage.from(AVATARS_BUCKET).remove([memberId]);
    if (removeError) {
      throw new ActionError({
        code: 'INTERNAL_SERVER_ERROR',
        message: "We couldn't delete your photo, so nothing was deleted. Please try again.",
      });
    }
  }

  // Guarding on the hash means a password changed elsewhere in the
  // meantime stops the delete.
  const removal = supabaseAdmin.from('members').delete().eq('id', memberId);
  const guarded = member.password_hash === null
    ? removal.is('password_hash', null)
    : removal.eq('password_hash', member.password_hash);
  const { data: deleted, error } = await guarded.select('id');

  if (error || !deleted || deleted.length === 0) {
    // The photo is already gone, so stop the account pointing at it.
    if (member.avatar_url) {
      await supabaseAdmin.from('members').update({ avatar_url: null }).eq('id', memberId);
    }
    if (error) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Failed to delete account' });
    }
    throw new ActionError({
      code: 'UNAUTHORIZED',
      message: 'Your password was just changed elsewhere. Log in again and retry.',
    });
  }

  // Awaited: in an SSR function an un-awaited hook may never reach Netlify.
  if (authoredContent) await triggerNetlifyBuild();
}

export function clearSessionCookies(cookies: AstroCookies): void {
  cookies.delete('session', { path: '/' });
  cookies.delete('cnf_logged_in', { path: '/' });
  cookies.delete('cnf_avatar_hint', { path: '/' });
}
