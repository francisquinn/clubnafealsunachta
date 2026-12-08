# Club na Fealsúnachta

Website for Club na Fealsúnachta, a philosophical discussion club based in Trieste.

Built with [Astro](https://astro.build), [React](https://react.dev), and [Supabase](https://supabase.com). Deployed on [Netlify](https://netlify.com).

## Features

- Events listing and detail pages
- Blog
- Newsletter signup (Mailchimp)
- Member accounts (registration, email verification, profile editing, password change, sign-in with Google)
- Admin console for managing posts and events
- Contact and topic suggestion forms
- Privacy policy page

## Local Development

### Prerequisites

- Node.js 18+
- A Supabase project (see `supabase/schema.sql` for the schema)
- A Mailchimp account (for newsletter functionality)
- A Netlify site (for `npm run sync-env`, see below)

### Setup

```bash
npm install
```

Pull environment variables from Netlify into a local `.env` (requires the Netlify CLI logged into an account with access to this site):

```bash
npm run sync-env
```

### Google sign-in

Needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from a Google Cloud OAuth web client, with `<origin>/api/auth/google/callback` as an authorised redirect URI. One client can serve every environment: add `http://localhost:4321` and the production origin as authorised origins, and their callbacks as redirect URIs. While the OAuth consent screen is in Testing, only listed test users can sign in.

### Running against a local Supabase

To try sign-up and sign-in without touching production data, run Supabase locally (needs Docker or Colima):

```bash
npx supabase start
```

Put the local URL and keys in a git-ignored `.env.local` (`SUPABASE_PROJECT_URL`, `SUPABASE_API_KEY`, `SUPABASE_SECRET_KEY`, plus a throwaway `JWT_SECRET`), with `MAILCHIMP_*`, `EMAIL_INFO` and `ZOHO_*` set to empty so no real emails go out. `npx supabase status -o env` prints the keys.

`src/lib/supabase.ts` loads `.env` with dotenv, and that wins over `.env.local`, so export the overrides into the shell when starting the dev server, or it will talk to production:

```bash
set -a; . ./.env.local; set +a; npm run dev
```

Local emails don't send, so confirm a new password account by setting `email_verified_at` on its `members` row.

### Run

```bash
npm run dev
```

### Test

```bash
npm test
```

## Project Structure

```
src/
  actions/       # Astro server actions
  components/    # Astro and React components
  layouts/       # Page layouts
  lib/           # Supabase client, auth, email helpers
  loaders/       # Astro content loaders (events, posts)
  pages/         # File-based routes
  styles/        # Global CSS
  types/         # TypeScript types
  utils/         # Shared utilities
  middleware.ts  # Session-token auth, CSRF trusted-origin checks, admin-route gating
supabase/
  schema.sql     # Database schema
scripts/
  sync-env.mjs   # Pulls env vars from Netlify into .env
```
