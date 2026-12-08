import { defineAction, ActionError } from 'astro:actions';
import { verifySession, verifyPassword } from '../lib/auth';
import { supabaseAdmin } from '../lib/supabase';
import { deleteMember, clearSessionCookies } from '../lib/deleteMember';

// #210: a member deletes their own account, confirmed with their password.
// Deleting the members row cascades to chapter memberships, chapter admin
// rights and RSVPs; their posts and events stay up with no author, shown as
// "Former member" (author_id/created_by are ON DELETE SET NULL).
export const deleteAccount = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const token = context.cookies.get('session')?.value;
    const payload = await verifySession(token);
    if (!payload) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
    }

    const password = formData.get('password') as string;
    if (!password) {
      throw new ActionError({ code: 'BAD_REQUEST', message: 'Enter your password to delete your account' });
    }

    if (!supabaseAdmin) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
    }

    const { data: member } = await supabaseAdmin
      .from('members')
      .select('password_hash, is_admin, avatar_url')
      .eq('id', payload.memberId)
      .single();

    if (!member) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
    }

    const valid = await verifyPassword(password, member.password_hash);
    if (!valid) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'Password is incorrect' });
    }

    await deleteMember(payload.memberId, member);
    clearSessionCookies(context.cookies);

    return { success: true };
  },
});
