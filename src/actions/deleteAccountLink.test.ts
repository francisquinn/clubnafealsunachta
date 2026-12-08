// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// #250: deleting an account that has no password.
const state = vi.hoisted(() => ({
  session: null as { memberId: string } | null,
  member: null as Record<string, unknown> | null,
  deleted: [] as string[],
  sent: [] as unknown[][],
}));

vi.mock('astro:actions', async () => (await import('../test/astroActions')).mockActionModule());
vi.mock('../lib/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/auth')>()),
  verifySession: () => Promise.resolve(state.session),
}));
vi.mock('../lib/deleteMember', () => ({
  deleteMember: (id: string) => {
    state.deleted.push(id);
    return Promise.resolve();
  },
  clearSessionCookies: vi.fn(),
}));
vi.mock('../lib/deleteAccountEmail', () => ({
  sendDeleteAccountEmail: (...args: unknown[]) => {
    state.sent.push(args);
    return Promise.resolve();
  },
}));
vi.mock('../lib/supabase', async () => {
  const { stubFrom, stubQuery } = await import('../test/supabaseStub');
  return {
    supabaseAdmin: {
      from: stubFrom({
        members: () =>
          stubQuery((calls) =>
            calls.some((c) => c.method === 'update') ? { data: [{ id: 'm1' }], error: null } : { data: state.member, error: null },
          ),
      }),
    },
  };
});

import { requestAccountDeletion, confirmAccountDeletion } from './deleteAccountLink';
import { createDeleteAccountToken, createSessionToken } from '../lib/auth';

type Handler = (formData: FormData, context: unknown) => Promise<unknown>;
const requestLink = (requestAccountDeletion as unknown as { handler: Handler }).handler;
const confirm = (confirmAccountDeletion as unknown as { handler: Handler }).handler;
const context = { url: new URL('http://localhost/'), cookies: { get: () => undefined } };

function withToken(token: string) {
  const data = new FormData();
  data.set('token', token);
  return data;
}

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  state.session = { memberId: 'm1' };
  state.member = { email: 'a@x.ie', password_hash: null, is_admin: false, avatar_url: null, sessions_valid_after: null };
  state.deleted = [];
  state.sent = [];
});

describe('requestAccountDeletion', () => {
  it('emails the link and deletes nothing', async () => {
    await requestLink(new FormData(), context);
    expect(state.sent).toEqual([['a@x.ie', 'm1', 'http://localhost']]);
    expect(state.deleted).toEqual([]);
  });

  it('refuses a logged-out caller or a member with a password', async () => {
    state.member!.password_hash = 'salt:hash';
    await expect(requestLink(new FormData(), context)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    state.session = null;
    await expect(requestLink(new FormData(), context)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.sent).toEqual([]);
  });
});

describe('confirmAccountDeletion', () => {
  it('deletes with a valid link', async () => {
    await confirm(withToken(createDeleteAccountToken('m1')), context);
    expect(state.deleted).toEqual(['m1']);
  });

  it('rejects a session token used as a delete link', async () => {
    await expect(confirm(withToken(createSessionToken('m1', false, 'a')), context)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.deleted).toEqual([]);
  });

  it.each([
    ['a password has since been set', { password_hash: 'salt:hash' }],
    ['sessions were since revoked', { sessions_valid_after: new Date(Date.now() + 60_000).toISOString() }],
  ])('rejects the link once %s', async (_label, change) => {
    Object.assign(state.member!, change);
    await expect(confirm(withToken(createDeleteAccountToken('m1')), context)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.deleted).toEqual([]);
  });
});
