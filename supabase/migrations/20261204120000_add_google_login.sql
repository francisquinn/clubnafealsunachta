-- #250: Google sign-in. google_sub is Google's stable account ID; members who
-- joined with Google have no password.
ALTER TABLE members ADD COLUMN IF NOT EXISTS google_sub TEXT UNIQUE;
ALTER TABLE members ALTER COLUMN password_hash DROP NOT NULL;
-- Cooldown for the emailed account-deletion link.
ALTER TABLE members ADD COLUMN IF NOT EXISTS delete_link_sent_at TIMESTAMP WITH TIME ZONE;
