import { defineAction, ActionError } from 'astro:actions';
import { z } from 'astro/zod';
import { supabaseAdmin } from '../lib/supabase';
import { requireAdmin } from '../lib/auth';
import {
  DUPLICATE_TOPIC_MESSAGE,
  MAX_TOPIC_TITLE_LENGTH,
  UNIQUE_VIOLATION,
  normalizeTopicTitle,
} from '../lib/topics';

// Topic bank actions. Every admin (super or chapter) has full access: the
// bank is shared by all chapters. Topics are admin-only and read live, so
// nothing here triggers a site rebuild.

async function requireTopicAdmin(request: Request) {
  if (!(await requireAdmin(request))) {
    throw new ActionError({ code: 'UNAUTHORIZED', message: 'Not authenticated' });
  }
  if (!supabaseAdmin) {
    throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: 'Supabase not configured' });
  }
  return supabaseAdmin;
}

function readTitle(formData: FormData): string {
  const title = normalizeTopicTitle(formData.get('title'));
  if (!title) {
    throw new ActionError({ code: 'BAD_REQUEST', message: 'Missing required fields' });
  }
  if (title.length > MAX_TOPIC_TITLE_LENGTH) {
    throw new ActionError({ code: 'BAD_REQUEST', message: `Title must be ${MAX_TOPIC_TITLE_LENGTH} characters or fewer` });
  }
  return title;
}

function throwWriteError(error: { code?: string; message: string }): never {
  if (error.code === UNIQUE_VIOLATION) {
    throw new ActionError({ code: 'BAD_REQUEST', message: DUPLICATE_TOPIC_MESSAGE });
  }
  throw new ActionError({ code: 'INTERNAL_SERVER_ERROR', message: error.message });
}

const idInput = z.object({ id: z.number().int().positive() });

export const createTopic = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const client = await requireTopicAdmin(context.request);
    const title = readTitle(formData);

    const { error } = await client.from('topics').insert([{ title, status: 'available' }]);
    if (error) throwWriteError(error);

    return { success: true };
  },
});

export const updateTopic = defineAction({
  accept: 'form',
  handler: async (formData, context) => {
    const client = await requireTopicAdmin(context.request);
    const id = Number(formData.get('id'));
    if (!Number.isInteger(id) || id <= 0) {
      throw new ActionError({ code: 'BAD_REQUEST', message: 'Missing required fields' });
    }
    const title = readTitle(formData);

    const { data, error } = await client.from('topics').update({ title }).eq('id', id).select('id').maybeSingle();
    if (error) throwWriteError(error);
    if (!data) throw new ActionError({ code: 'NOT_FOUND', message: 'Topic not found' });

    return { success: true };
  },
});

export const deleteTopic = defineAction({
  input: idInput,
  handler: async ({ id }, context) => {
    const client = await requireTopicAdmin(context.request);

    const { data, error } = await client.from('topics').delete().eq('id', id).select('id').maybeSingle();
    if (error) throwWriteError(error);
    if (!data) throw new ActionError({ code: 'NOT_FOUND', message: 'Topic not found' });

    return { success: true };
  },
});

// Moves a member's suggestion into the bank.
export const approveTopic = defineAction({
  input: idInput,
  handler: async ({ id }, context) => {
    const client = await requireTopicAdmin(context.request);

    const { data, error } = await client
      .from('topics')
      .update({ status: 'available' })
      .eq('id', id)
      .eq('status', 'suggested')
      .select('id')
      .maybeSingle();
    if (error) throwWriteError(error);
    if (!data) throw new ActionError({ code: 'NOT_FOUND', message: 'Suggestion not found' });

    return { success: true };
  },
});

// Rejecting a suggestion deletes it. Only ever touches pending suggestions,
// so it can't remove a topic from the bank.
export const rejectTopic = defineAction({
  input: idInput,
  handler: async ({ id }, context) => {
    const client = await requireTopicAdmin(context.request);

    const { data, error } = await client
      .from('topics')
      .delete()
      .eq('id', id)
      .eq('status', 'suggested')
      .select('id')
      .maybeSingle();
    if (error) throwWriteError(error);
    if (!data) throw new ActionError({ code: 'NOT_FOUND', message: 'Suggestion not found' });

    return { success: true };
  },
});
