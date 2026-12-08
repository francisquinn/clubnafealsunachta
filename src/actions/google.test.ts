// @vitest-environment node
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

// #250: the username step and password linking.
const state = vi.hoisted(() => ({
  member: null as Record<string, unknown> | null,
  inserts: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  updateCalls: [] as { method: string; args: unknown[] }[][],
  copyAvatar: vi.fn(),
}));

vi.mock('../lib/googleAvatar', () => ({ copyGoogleAvatar: state.copyAvatar }));

vi.mock('astro:actions', async () => (await import('../test/astroActions')).mockActionModule());

vi.mock('../lib/supabase', async () => {
  const { stubFrom, stubQuery } = await import('../test/supabaseStub');
  const row = { id: 'm1', is_admin: false, username: 'alice', full_name: null, display_full_name: false, avatar_url: null };
  return {
    supabaseAdmin: {
      from: stubFrom({
        members: () =>
          stubQuery((calls) => {
            const insert = calls.find((c) => c.method === 'insert');
            const update = calls.find((c) => c.method === 'update');
            if (insert) state.inserts.push(insert.args[0] as Record<string, unknown>);
            if (update) {
              state.updates.push(update.args[0] as Record<string, unknown>);
              state.updateCalls.push([...calls]);
            }
            if (insert || update) return { data: row, error: null };
            return { data: calls.some((c) => c.method === 'ilike') ? null : state.member, error: null };
          }),
      }),
    },
  };
});

import { completeGoogleSignup, linkGoogleAccount } from './google';
import { createPending, PENDING_COOKIE } from '../lib/googleAuth';
import { hashPassword } from '../lib/auth';

type Handler = (formData: FormData, context: unknown) => Promise<unknown>;
const signup = (completeGoogleSignup as unknown as { handler: Handler }).handler;
const link = (linkGoogleAccount as unknown as { handler: Handler }).handler;

const identity = { sub: 'g1', email: 'a@corp.ie', name: 'Alice', authoritative: false };
let hash: string;

function context(kind?: 'signup' | 'link', who: typeof identity & { picture?: string } = identity) {
  const token = kind ? createPending(kind, who) : undefined;
  return {
    cookies: {
      get: (name: string) => (name === PENDING_COOKIE && token ? { value: token } : undefined),
      set: vi.fn(),
      delete: vi.fn(),
    },
  };
}

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret';
  hash = await hashPassword('Right-passw0rd');
});

beforeEach(() => {
  state.member = null;
  state.inserts = [];
  state.updates = [];
  state.updateCalls = [];
  state.copyAvatar.mockReset().mockResolvedValue(null);
});

describe('completeGoogleSignup', () => {
  it('creates a confirmed member with no password, using the Google email', async () => {
    const ctx = context('signup');
    await signup(form({ username: 'alice', email: 'other@evil.example' }), ctx);
    expect(state.inserts[0]).toMatchObject({ email: 'a@corp.ie', google_sub: 'g1', password_hash: null, is_admin: false });
    expect(state.inserts[0]!.email_verified_at).toEqual(expect.any(String));
    expect(ctx.cookies.set).toHaveBeenCalledWith('session', expect.any(String), expect.anything());
  });

  it("copies the Google photo for the new member, and still creates the account if that fails", async () => {
    const photo = 'https://lh3.googleusercontent.com/a/x=s96-c';
    await signup(form({ username: 'alice' }), context('signup', { ...identity, picture: photo }));
    expect(state.copyAvatar).toHaveBeenCalledWith('m1', photo);

    state.copyAvatar.mockResolvedValue(null);
    const ctx = context('signup', { ...identity, picture: photo });
    await expect(signup(form({ username: 'bob' }), ctx)).resolves.toEqual({ success: true });
    expect(ctx.cookies.set).toHaveBeenCalledWith('session', expect.any(String), expect.anything());
  });

  it.each([undefined, 'link' as const])('refuses without a sign-up token (%s)', async (kind) => {
    await expect(signup(form({ username: 'alice' }), context(kind))).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.inserts).toEqual([]);
  });
});

describe('linkGoogleAccount', () => {
  it('links with the right password', async () => {
    state.member = { id: 'm1', password_hash: hash, email_verified_at: '2026-01-01' };
    await link(form({ password: 'Right-passw0rd' }), context('link'));
    expect(state.updates).toEqual([{ google_sub: 'g1' }]);
  });

  it('only links an account nobody linked meanwhile', async () => {
    state.member = { id: 'm1', password_hash: hash, email_verified_at: '2026-01-01' };
    await link(form({ password: 'Right-passw0rd' }), context('link'));
    const guards = state.updateCalls[0]!.filter((c) => c.method === 'eq' || c.method === 'is').map((c) => [c.method, ...c.args]);
    expect(guards).toEqual(expect.arrayContaining([['eq', 'id', 'm1'], ['is', 'google_sub', null]]));
  });

  it.each([
    ['a wrong password', 'Wrong-passw0rd', true, '2026-01-01'],
    ['an unconfirmed account', 'Right-passw0rd', true, null],
    ['an account with no password', 'Right-passw0rd', false, '2026-01-01'],
  ])('refuses %s', async (_label, password, hasPassword, verified) => {
    state.member = { id: 'm1', password_hash: hasPassword ? hash : null, email_verified_at: verified };
    const ctx = context('link');
    await expect(link(form({ password }), ctx)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.updates).toEqual([]);
    expect(ctx.cookies.set).not.toHaveBeenCalled();
  });
});
