-- The topic bank no longer keeps a copy of the suggester's name. The admin
-- page looks the name up from suggested_by_member_id, so it follows the
-- member's current display name, and ON DELETE SET NULL clears the link (and
-- with it the name) when that member deletes their account.
--
-- suggested_by_member_id is still only set when the member chose to show
-- their name on the suggestion.

DROP TRIGGER IF EXISTS members_clear_topic_suggester_name ON public.members;
DROP FUNCTION IF EXISTS public.clear_topic_suggester_name();
ALTER TABLE public.topics DROP COLUMN IF EXISTS suggested_by_name;

-- The imported topics came from the Trieste chapter's notes: give them that
-- chapter, so the bank shows where they came from. Only the rows credited to
-- their author at import are touched; topics added by hand stay as they are.
UPDATE public.topics
SET suggested_chapter_id = (SELECT id FROM public.chapters WHERE slug = 'trieste')
WHERE suggested_chapter_id IS NULL
  AND suggested_by_member_id = 'df7b1ff5-0112-48c4-9161-de9bffa16d8e';
