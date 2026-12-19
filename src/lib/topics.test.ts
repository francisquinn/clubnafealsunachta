import { describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_TOPIC_TITLE_LENGTH,
  normalizeTopicTitle,
  saveTopicSuggestions,
  uniqueTopicTitles,
} from './topics';

describe('normalizeTopicTitle', () => {
  it('trims and collapses whitespace, keeping the casing', () => {
    expect(normalizeTopicTitle('  Black   holes \n')).toBe('Black holes');
  });

  it('turns non-strings into an empty title', () => {
    expect(normalizeTopicTitle(null)).toBe('');
    expect(normalizeTopicTitle(42)).toBe('');
  });
});

describe('uniqueTopicTitles', () => {
  it('drops blanks and case-insensitive repeats, keeping the first spelling', () => {
    expect(uniqueTopicTitles(['Freedom', ' freedom ', '', '  ', 'Money'])).toEqual(['Freedom', 'Money']);
  });

  it('caps each title at the maximum length', () => {
    const [title] = uniqueTopicTitles(['x'.repeat(MAX_TOPIC_TITLE_LENGTH + 50)]);
    expect(title).toHaveLength(MAX_TOPIC_TITLE_LENGTH);
  });
});

describe('saveTopicSuggestions', () => {
  function clientReturning(results: Array<{ error: { code?: string; message: string } | null } | Error>) {
    const inserted: Record<string, unknown>[] = [];
    const insert = vi.fn((row: Record<string, unknown>) => {
      inserted.push(row);
      const next = results.shift() ?? { error: null };
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    });
    const client = { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient;
    return { client, inserted };
  }

  it('saves each title as a pending suggestion for the chapter', async () => {
    const { client, inserted } = clientReturning([]);
    const result = await saveTopicSuggestions(client, { titles: ['Boredom', 'Luck'], chapterId: 3, suggestedByName: 'Aoife', suggestedByMemberId: 'm-1' });

    expect(result).toEqual({ saved: 2, duplicates: 0, failed: 0 });
    expect(inserted).toEqual([
      { title: 'Boredom', status: 'suggested', suggested_chapter_id: 3, suggested_by_name: 'Aoife', suggested_by_member_id: 'm-1' },
      { title: 'Luck', status: 'suggested', suggested_chapter_id: 3, suggested_by_name: 'Aoife', suggested_by_member_id: 'm-1' },
    ]);
  });

  it('stores no name when the member chose not to show it', async () => {
    const { client, inserted } = clientReturning([]);
    await saveTopicSuggestions(client, { titles: ['Boredom'], chapterId: 3, suggestedByName: null, suggestedByMemberId: null });
    expect(inserted[0]).toMatchObject({ suggested_by_name: null, suggested_by_member_id: null });
  });

  it('drops titles already in the bank or pending without counting them as failures', async () => {
    const { client } = clientReturning([{ error: { code: '23505', message: 'duplicate key' } }, { error: null }]);
    const result = await saveTopicSuggestions(client, { titles: ['Freedom', 'Luck'], chapterId: 3, suggestedByName: null, suggestedByMemberId: null });
    expect(result).toEqual({ saved: 1, duplicates: 1, failed: 0 });
  });

  it('only sends one copy of a title repeated in the same submission', async () => {
    const { client, inserted } = clientReturning([]);
    await saveTopicSuggestions(client, { titles: ['Luck', 'luck '], chapterId: 3, suggestedByName: null, suggestedByMemberId: null });
    expect(inserted).toHaveLength(1);
  });

  it('counts other errors and rejections as failures instead of throwing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = clientReturning([{ error: { code: '500', message: 'boom' } }, new Error('network down')]);
    const result = await saveTopicSuggestions(client, { titles: ['A', 'B'], chapterId: 3, suggestedByName: null, suggestedByMemberId: null });
    expect(result).toEqual({ saved: 0, duplicates: 0, failed: 2 });
    error.mockRestore();
  });
});
