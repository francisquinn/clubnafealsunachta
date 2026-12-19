import { describe, it, expect, vi, beforeEach } from 'vitest';

// Handler-level tests for the topic bank actions, same harness as
// posts.test.ts: defineAction/ActionError mocked, requireAdmin stubbed per
// test, and supabaseAdmin replaced by a chainable fake that records each
// call and resolves to state.result.
type Call = { method: string; args: unknown[] };

const state = vi.hoisted(() => ({
  admin: null as { memberId: string; isSuperAdmin: boolean; chapterIds: number[] } | null,
  calls: [] as Call[],
  result: { data: null as unknown, error: null as { code?: string; message: string } | null },
}));

vi.mock('astro:actions', async () => (await import('../test/astroActions')).mockActionModule());

vi.mock('../lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/auth')>();
  return { ...actual, requireAdmin: () => state.admin };
});

vi.mock('../lib/supabase', () => {
  const builder: Record<string, unknown> = {};
  for (const method of ['insert', 'update', 'delete', 'select', 'eq', 'order', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      state.calls.push({ method, args });
      return builder;
    };
  }
  // Awaiting the chain at any point resolves to the configured result.
  builder.then = (resolve: (value: unknown) => unknown) => resolve(state.result);
  return {
    supabaseAdmin: {
      from: (table: string) => {
        state.calls.push({ method: 'from', args: [table] });
        return builder;
      },
    },
  };
});

import { createTopic, updateTopic, deleteTopic, approveTopic, rejectTopic } from './topics';

type Handler = (input: unknown, context: { request: Request }) => Promise<unknown>;
const run = (action: unknown, input: unknown) =>
  (action as { handler: Handler }).handler(input, { request: new Request('http://localhost/') });

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const called = (method: string) => state.calls.filter((c) => c.method === method).map((c) => c.args);

beforeEach(() => {
  state.admin = { memberId: 'm1', isSuperAdmin: false, chapterIds: [2] };
  state.calls = [];
  state.result = { data: { id: 1 }, error: null };
});

describe('admin gate', () => {
  it.each([
    ['createTopic', createTopic, form({ title: 'Luck' })],
    ['updateTopic', updateTopic, form({ id: '1', title: 'Luck' })],
    ['deleteTopic', deleteTopic, { id: 1 }],
    ['approveTopic', approveTopic, { id: 1 }],
    ['rejectTopic', rejectTopic, { id: 1 }],
  ])('%s refuses non-admins without touching the database', async (_name, action, input) => {
    state.admin = null;
    await expect(run(action, input)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(state.calls).toEqual([]);
  });

  it('lets a chapter admin (not only super admins) manage the shared bank', async () => {
    await expect(run(createTopic, form({ title: 'Luck' }))).resolves.toEqual({ success: true });
  });
});

describe('createTopic', () => {
  it('adds a normalized title straight into the bank', async () => {
    await run(createTopic, form({ title: '  Black   holes ' }));
    expect(called('from')).toEqual([['topics']]);
    expect(called('insert')).toEqual([[[{ title: 'Black holes', status: 'available' }]]]);
  });

  it('refuses a blank title', async () => {
    await expect(run(createTopic, form({ title: '   ' }))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(called('insert')).toEqual([]);
  });

  it('refuses an over-long title', async () => {
    await expect(run(createTopic, form({ title: 'x'.repeat(201) }))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('reports a duplicate title as a form error', async () => {
    state.result = { data: null, error: { code: '23505', message: 'duplicate key' } };
    await expect(run(createTopic, form({ title: 'Freedom' }))).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'That topic is already in the bank or waiting for approval',
    });
  });
});

describe('updateTopic', () => {
  it('renames the topic by id', async () => {
    await run(updateTopic, form({ id: '7', title: 'Where’s the limit?' }));
    expect(called('update')).toEqual([[{ title: 'Where’s the limit?' }]]);
    expect(called('eq')).toEqual([['id', 7]]);
  });

  it('refuses a missing id', async () => {
    await expect(run(updateTopic, form({ title: 'Luck' }))).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('reports a missing topic', async () => {
    state.result = { data: null, error: null };
    await expect(run(updateTopic, form({ id: '7', title: 'Luck' }))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('deleteTopic', () => {
  it('deletes the topic by id', async () => {
    await run(deleteTopic, { id: 7 });
    expect(called('delete')).toHaveLength(1);
    expect(called('eq')).toEqual([['id', 7]]);
  });
});

describe('approveTopic', () => {
  it('only moves a pending suggestion into the bank', async () => {
    await run(approveTopic, { id: 7 });
    expect(called('update')).toEqual([[{ status: 'available' }]]);
    expect(called('eq')).toEqual([['id', 7], ['status', 'suggested']]);
  });

  it('reports a suggestion that is gone or already approved', async () => {
    state.result = { data: null, error: null };
    await expect(run(approveTopic, { id: 7 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('rejectTopic', () => {
  it('deletes only a pending suggestion, never a topic in the bank', async () => {
    await run(rejectTopic, { id: 7 });
    expect(called('delete')).toHaveLength(1);
    expect(called('eq')).toEqual([['id', 7], ['status', 'suggested']]);
  });
});
