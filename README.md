# Family tree

A private, invite-only family archive for phones: pan through the generations, tap a person, open the scans behind each fact.

- **App:** Next.js, Tailwind, GSAP (Draggable, Inertia, DrawSVG, Flip), d3-hierarchy, OpenSeadragon
- **Data:** Supabase Postgres for people, claims, evidence and documents; private Storage buckets for family scans
- **Rule:** a document isn't a fact. Documents support claims, claims support the tree, and each claim has a grade.

## Run it

1. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
2. Apply `supabase/migrations` in order.
3. Add a row to `private.invites` (lowercase email, role `owner`) for the first person. For everyone after that, `viewer` is the usual role, and `person_id` is who they are in the tree, so it opens on them.
4. In Supabase Auth, set the Site URL and allow `<site>/auth/callback` as a redirect. Set up custom SMTP, or only your Supabase team gets email. Put `{{ .Token }}` in both the **Confirm sign up** and **Magic link or OTP** templates, with no link: people type the code.
5. Deploy `supabase/functions` with JWT checking off (they check their own key), if you want the research tool.
6. `npm install && npm run dev`
7. Optional: set `HISTORICAL_BORDERS=1` where the app is built, and each build adds the borders as they were to the map. That data is GPL-3.0, so its terms apply if you share a copy that includes it.

Working on it, or researching the family? Read [AGENTS.md](AGENTS.md).

Family data, scans and research notes belong in Supabase, never in this repository. `npm install` sets up a check that stops a push with a name or place from your tree in it, if `FAMILY_API` and your key are set.

## Before you trust it with your family

It holds details about living people and can recognise faces in photos. Check the access rules in `supabase/migrations` yourself, keep the storage buckets private, and ask people before turning on face recognition. It comes with no warranty.

## Licence

Made by [David Botos](https://github.com/David-Botos). MIT, see [LICENSE](LICENSE). Some parts have their own terms:

- GSAP, installed from npm, has its own [no-charge licence](https://gsap.com/standard-license), which isn't open source.
- The genealogy skill in `.claude/skills` is MIT, by Stas Kulesh.
- The face models in `public/faces` are MIT and Apache 2.0. See `public/faces/SOURCE.md`.
- The coast outlines come from world-atlas and us-atlas (ISC). See `public/LICENSE-outlines.txt`.
