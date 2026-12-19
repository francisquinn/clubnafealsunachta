-- Topic bank for discussion nights, managed in the admin console.
--
-- One bank shared by every chapter. A topic is 'available' (in the bank) or
-- 'suggested' (sent in by a member through /suggest-topic, waiting for an
-- admin to approve it; rejecting deletes the row). Topics aren't linked to
-- events.
--
-- suggested_by_name and suggested_by_member_id are only set when the member
-- chose to show their name on the suggestion; otherwise only the chapter is
-- kept, never the member. The name stays after approval so admins can see who
-- suggested a topic, and is cleared when that member deletes their account
-- (the member id is only kept to make that possible).
--
-- Titles are unique ignoring case and surrounding spaces, which is also what
-- drops a repeat suggestion of a topic already in the bank or pending.
-- Admin-only data: RLS on with no policies, so only the service role reads
-- or writes it.

CREATE TABLE public.topics (
  id                   serial PRIMARY KEY,
  title                text NOT NULL CHECK (btrim(title) <> ''),
  status               text NOT NULL DEFAULT 'available' CHECK (status IN ('suggested', 'available')),
  suggested_chapter_id integer REFERENCES public.chapters(id) ON DELETE SET NULL,
  suggested_by_name    text,
  suggested_by_member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
  created_at           timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX topics_title_unique_idx ON public.topics (lower(btrim(title)));

ALTER TABLE public.topics ENABLE ROW LEVEL SECURITY;

-- Runs before the member row goes, while suggested_by_member_id still points
-- at it (ON DELETE SET NULL would otherwise leave the name behind unlinked).
CREATE FUNCTION public.clear_topic_suggester_name() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE public.topics SET suggested_by_name = NULL WHERE suggested_by_member_id = OLD.id;
  RETURN OLD;
END;
$$;

CREATE TRIGGER members_clear_topic_suggester_name
  BEFORE DELETE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.clear_topic_suggester_name();
