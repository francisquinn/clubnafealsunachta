import { defineAction, ActionError } from 'astro:actions';
import { verifySession, verifyDeleteAccountToken, isSessionRevoked } from '../lib/auth';
import { sendDeleteAccountEmail } from '../lib/deleteAccountEmail';
import { deleteMember, clearSessionCookies } from '../lib/deleteMember';
import { supabaseAdmin } from '../lib/supabase';

export const DELETE_LINK_COOLDOWN_MS = 5 * 60 * 1000;
const SITE_ORIGIN = 'https://clubnafealsunachta.com';
const SEND_FAILED = "We couldn't send the confirmation email. Please try again.";

// #250: a member with no password confirms deletion through a link sent to
// their email. Members with a password use deleteAccount.
export const requestAccountDeletion = defineAction({
  accept: 'form',
  handler: async (_formData, context) => {
    const origin = import.meta.env.PROD ? (context.site?.origin ?? SITE_ORIGIN) : context.url.origin;
    const payload = await verifySession(context.cookies.get('session')?.value);
    if (!payload) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
    }
    if (!supabaseAdmin) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
    }

    const { data: member } = await supabaseAdmin
      .from('members')
      .select('email, password_hash')
      .eq('id', payload.memberId)
      .single();
    if (!member) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
    }
    if (member.password_hash !== null) {
      throw new ActionError({ code: 'BAD_REQUEST', message: 'Reload the page and delete your account with your password.' });
    }

    const now = new Date();
    const cutoff = new Date(now.getTime() - DELETE_LINK_COOLDOWN_MS).toISOString();
    const { data: claimed, error } = await supabaseAdmin
      .from('members')
      .update({ delete_link_sent_at: now.toISOString() })
      .eq('id', payload.memberId)
      .or(`delete_link_sent_at.is.null,delete_link_sent_at.lt.${cutoff}`)
      .select('id');
    if (error) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: SEND_FAILED });
    }
    if (!claimed || claimed.length === 0) {
      throw new ActionError({ code: 'TOO_MANY_REQUESTS', message: "You've just asked for a link. Please wait a few minutes." });
    }

    try {
      await sendDeleteAccountEmail(member.email, payload.memberId, origin);
    } catch (err) {
      console.error('Failed to send account deletion email', err);
      await supabaseAdmin.from('members').update({ delete_link_sent_at: null }).eq('id', payload.memberId);
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: SEND_FAILED });
    }
    return { success: true };
  },
});

// A POST from the confirm page, never the GET itself: mail scanners open links.
export const confirmAccountDeletion = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const invalid = new ActionError({
      code: 'UNAUTHORIZED',
      message: 'This link is invalid or has expired. Ask for a new one from your account settings.',
    });
    const payload = verifyDeleteAccountToken((formData.get('token') as string | null) ?? '');
    if (!payload) throw invalid;
    if (!supabaseAdmin) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
    }

    const { data: member } = await supabaseAdmin
      .from('members')
      .select('password_hash, is_admin, avatar_url, sessions_valid_after')
      .eq('id', payload.memberId)
      .single();
    if (!member || member.password_hash !== null || isSessionRevoked(payload.iat, member.sessions_valid_after)) {
      throw invalid;
    }

    await deleteMember(payload.memberId, member);

    // The link may be opened in a browser logged in as someone else.
    const session = await verifySession(context.cookies.get('session')?.value);
    if (!session) clearSessionCookies(context.cookies);
    return { success: true };
  },
});
