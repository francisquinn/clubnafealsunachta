import { defineAction, ActionError } from 'astro:actions';
import type { AstroCookies } from 'astro';
import { createSessionToken, loggedInHintCookie, setAvatarHintCookie, setSessionCookie, verifyPassword, SESSION_DURATION_MS } from '../lib/auth';
import { copyGoogleAvatar } from '../lib/googleAvatar';
import { PENDING_COOKIE, readPending } from '../lib/googleAuth';
import { SIGN_IN_FIELDS, type SignInMember } from '../lib/googleSignIn';
import { memberInsertErrorMessage } from '../lib/memberErrors';
import { escapeLikePattern } from '../lib/username';
import { supabaseAdmin } from '../lib/supabase';
import { validateUsername } from '../utils/validation';

const EXPIRED = 'That took too long. Start again with "Continue with Google".';

function logIn(cookies: AstroCookies, member: SignInMember): void {
  setSessionCookie(cookies, createSessionToken(member.id, member.is_admin, member.username));
  // The value loggedInHintCookie() puts in a header, set through the helper.
  cookies.set('cnf_logged_in', loggedInHintCookie().split(';')[0]!.split('=')[1]!, {
    secure: import.meta.env.PROD,
    sameSite: 'strict',
    path: '/',
    maxAge: Math.floor(SESSION_DURATION_MS / 1000),
  });
  setAvatarHintCookie(cookies, member);
  cookies.delete(PENDING_COOKIE, { path: '/' });
}

// #250: the username step for a new Google member. The account is only
// created here, already confirmed and with no password.
export const completeGoogleSignup = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const pending = readPending('signup', context.cookies.get(PENDING_COOKIE)?.value);
    if (!pending) throw new ActionError({ code: 'UNAUTHORIZED', message: EXPIRED });
    const username = (formData.get('username') as string | null)?.trim() ?? '';
    const usernameError = validateUsername(username);
    if (usernameError) throw new ActionError({ code: 'BAD_REQUEST', message: usernameError });
    if (!supabaseAdmin) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
    }

    const { data: taken } = await supabaseAdmin
      .from('members')
      .select('id')
      .ilike('username', escapeLikePattern(username))
      .maybeSingle();
    if (taken) throw new ActionError({ code: 'CONFLICT', message: 'That username is already taken' });

    const { data: member, error } = await supabaseAdmin
      .from('members')
      .insert({
        username,
        email: pending.email,
        google_sub: pending.sub,
        password_hash: null,
        is_admin: false,
        email_verified_at: new Date().toISOString(),
      })
      .select(SIGN_IN_FIELDS)
      .single();
    if (error) throw new ActionError(memberInsertErrorMessage(error));

    // Best-effort: a missing photo never stops the account being created.
    const avatarUrl = await copyGoogleAvatar(member.id, pending.picture);
    logIn(context.cookies, { ...member, avatar_url: avatarUrl ?? member.avatar_url } as SignInMember);
    return { success: true };
  },
});

// #250: for an address Google doesn't run, the member proves the existing
// account is theirs with its password before it's linked.
export const linkGoogleAccount = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const pending = readPending('link', context.cookies.get(PENDING_COOKIE)?.value);
    if (!pending) throw new ActionError({ code: 'UNAUTHORIZED', message: EXPIRED });
    if (!supabaseAdmin) {
      throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
    }
    const password = (formData.get('password') as string | null) ?? '';

    const { data: member } = await supabaseAdmin
      .from('members')
      .select('id, password_hash, email_verified_at')
      .eq('email', pending.email)
      .maybeSingle();
    if (!member?.email_verified_at || !(await verifyPassword(password, member.password_hash))) {
      throw new ActionError({ code: 'UNAUTHORIZED', message: 'That password is incorrect' });
    }

    const { data: linked, error } = await supabaseAdmin
      .from('members')
      .update({ google_sub: pending.sub })
      .eq('id', member.id)
      .is('google_sub', null)
      .select(SIGN_IN_FIELDS);
    if (error || !linked?.[0]) {
      throw new ActionError({ code: 'CONFLICT', message: "We couldn't link that account. Please try again." });
    }

    logIn(context.cookies, linked[0] as SignInMember);
    return { success: true };
  },
});
