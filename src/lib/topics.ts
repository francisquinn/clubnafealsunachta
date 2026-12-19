import type { SupabaseClient } from '@supabase/supabase-js';

// Topic bank (see supabase/migrations/20261218120000_add_topics.sql).

export const MAX_TOPIC_TITLE_LENGTH = 200;

// Most topics one suggestion may carry; the form stops at this and the endpoint refuses more.
export const MAX_TOPICS_PER_SUGGESTION = 10;

// Postgres unique_violation: the title is already in the bank or pending
// (topics_title_unique_idx ignores case and surrounding spaces).
export const UNIQUE_VIOLATION = '23505';

export const DUPLICATE_TOPIC_MESSAGE = 'That topic is already in the bank or waiting for approval';

// Trims and collapses inner runs of whitespace. Casing is left as typed.
export function normalizeTopicTitle(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
}

// Normalized, non-empty titles with case-insensitive repeats dropped,
// keeping the first spelling.
export function uniqueTopicTitles(titles: unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of titles) {
    const title = normalizeTopicTitle(raw).slice(0, MAX_TOPIC_TITLE_LENGTH);
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    result.push(title);
  }
  return result;
}

export type TopicSuggestionResult = { saved: number; duplicates: number; failed: number };

// Saves member suggestions as 'suggested' topics. A title already in the bank
// or pending is dropped (the unique index refuses it); any other failure is
// counted and logged, never thrown, so the caller can still send its email.
// suggestedByName and suggestedByMemberId are only passed when the member
// chose to show their name; the id lets account deletion clear the name.
export async function saveTopicSuggestions(
  client: SupabaseClient,
  { titles, chapterId, suggestedByName, suggestedByMemberId }: {
    titles: string[];
    chapterId: number;
    suggestedByName: string | null;
    suggestedByMemberId: string | null;
  },
): Promise<TopicSuggestionResult> {
  const result: TopicSuggestionResult = { saved: 0, duplicates: 0, failed: 0 };
  for (const title of uniqueTopicTitles(titles)) {
    try {
      const { error } = await client.from('topics').insert({
        title,
        status: 'suggested',
        suggested_chapter_id: chapterId,
        suggested_by_name: suggestedByName,
        suggested_by_member_id: suggestedByMemberId,
      });
      if (!error) result.saved++;
      else if (error.code === UNIQUE_VIOLATION) result.duplicates++;
      else {
        result.failed++;
        console.error('Failed to save topic suggestion:', error.message);
      }
    } catch (err) {
      result.failed++;
      console.error('Failed to save topic suggestion:', err instanceof Error ? err.message : err);
    }
  }
  return result;
}
