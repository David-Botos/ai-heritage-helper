# Working on the family tree

A private family archive, made for phones, and the genealogy research that fills it. The research matters most: the app is only as interesting as what's in it. “The owner” below is whoever set the archive up.

## Start here

1. Read the genealogy skill, `.claude/skills/genealogy-research/SKILL.md`, before any research. It covers evidence, identity, handwriting, naming customs and sources by region.
2. Run `npm install`, then `node tools/family.mjs todo`. This is the research log: every open question, what was tried, and the next step.
3. Run `node tools/family.mjs person "<name>"` and `gaps "<name>"` for the person in question. Check what's saved, with what evidence, and what's missing, before searching or asking.
4. Take everything out of each record while it's open. See [the checklist](#take-everything-out-of-a-record-the-first-time).

**No family data goes in this repository.** That includes names, scans, notes, test data and commit messages. It all lives in Supabase. **This repository is public**, and so is every commit message the moment it's pushed. `npm install` turns on a check (`tools/check-private.mjs`) that stops a push with a name or place from the tree in it. It misses a first name on its own, so read your diff too. Never skip it with `--no-verify`. If it says it didn't check, set `FAMILY_API` before pushing. Leave session links out of commits and pull requests.

## Working with the owner

- Assume everyone is on a phone. Keep messages short, in plain words, with steps that work on a phone. A finished feature works by touch at phone width.
- Findings come first. Say what a record shows, how sure you are, and what it changes in the tree. Then name one or two best next steps.
- Many messages are a screenshot, a scan or a gravestone photo with no words. Treat that as "is this ours, and what does it tell us?" Read the whole image, compare it with the tree, answer, and save what holds up.
- For "is this the same person?", lead with yes, no or not sure, then the detail that decides it. A clear no is useful: log it so nobody checks it again.
- The owner steers the research and can open sites that you can't. Give exact things to type: site, collection, name spellings, year range, place, and what a right match would look like.
- The owner wants documents shown with the people they're about, and discoveries told as stories. Family memories count as sources, so save who said it.
- "Yes" approves what you just described, not more. Ask before anything that costs money, deletes family data, changes who can get in, or is hard to undo.
- After saving, say what you saved.
- Never ask for a key or password in chat.

## A document isn't a fact

```
document → claim_evidence → claim (graded) → name, event, parent, partner or fact about a person
```

- Every parent link needs a claim. Give every other fact one too, with its evidence.
- Grades are the skill's: `proven`, `probable`, `possible`, `unresolved`, `disproven`. Put the reasoning in `rationale`.
- Someone close who isn't related by blood or marriage, such as an honorary auntie or a godparent, goes in `close_ties`: `person_id` is the friend, `close_to_id` is who they're close to, and `kind` is the role. Both people's pages show the claim's statement under “Close to the family”, so write it to read well on either.
- One person, one record. Search `people` by every name and spelling before adding someone, including those under “Close to the family”. Someone named in a photo gets a record at once, even when nobody can place them yet: a `close_ties` row of kind `family, not placed yet` or `brother or sister, not placed yet` holds their place. When you learn how they’re related, link that same record with `parent_child` or `partnerships`, and the placeholder goes away by itself. If two records turn out to be one person, don’t add a third: tell the owner what matches and ask before joining them. Family can suggest it under “This is the same person as…”, and the owner joins them after seeing both side by side, at `/people/<id>/same/<other id>` (`join_people`). Send them that link rather than moving rows by hand. A pair they have called different is a `family_questions` row of kind `same`, answered `different`. If one record turns out to be two people, family can split it themselves under “This is really two people” on that person’s page, with Undo (`split_person`). A `research_log` row then says they aren’t the same person, so don’t join them again without new evidence.
- A couple is one `partnerships` row: `kind` is `marriage`, `divorced`, `partner` (never married) or `parents` (only known to have had a child together). A divorce is also an `event` of kind `divorce` with both people in `event_people`, dated if known, and a wedding is one of kind `marriage`. The labels, the years and who stands beside whom on the tree come from these. State a divorce plainly, and give a reason only if the person told it.
- `person_facts.basis` is `stated` when a record says it and `inferred` when we worked it out.
- An index, a photo of the page and a transcription of one record share an `independence_group`. They count once.
- A typed index is a lead. Get the page image before calling something proven. An index can make two people look like one, and only the page shows it.
- Norwegian records: a patronymic is not a family name, and a farm name can change when someone moves. Match on farm, parish, spouse and dates together.
- If a match rests on name and age alone, don't link it. Say what record would settle it.
- `documents.review_status` is `lead`, `accepted` or `rejected`. Keep rejected records, with the reason in `review_note`, linked to nobody.
- When a document reveals something, give it a `story_title` and a short `story`. Tell only what the evidence supports, and say what's still unknown.
- When something changes, also update the `bio_md` of the people it affects.
- Some things follow by themselves, by hand or by `save`: a proven or probable death marks the person as died, a new `display_name` keeps the old one as a `variant` in `person_names` (don’t add it yourself), and either one sets `bio_stale` unless the same save rewrites `bio_md`. The rules are in `0027_same_either_way.sql` and `0028_joined_stories.sql`.

### Take everything out of a record the first time

The map, timelines and stories run on saved places, dates and events. Something left in a transcript or a fact's wording doesn't show up in any of them, and going back for it later means reading the record twice. So finish a record before moving on.

**Before searching,** run `node tools/family.mjs gaps "<name>"`. It lists what's missing for that person, so you know what to look for in every record you open. Search for the gap, not only the question you started with.

**While the record is open,** go through it for each person named, and save what it gives:

| Look for | Save as |
|---|---|
| Birth, baptism, marriage, death, burial | An `event` with date and place. A baptism isn't a birth: save both |
| Where they were living on that date (census, draft card, certificate, obituary) | An `event` such as "living at …" for **everyone in the household who is ours**, each through `event_people` |
| Arrival, emigration, naturalisation, "came to … in …" | An `event` whose kind starts with "came to". The map uses that wording to date a crossing. Leave the place out if the landing place isn't given, and never guess it |
| A move, with where from and where to | One event at each end |
| Birthplaces of the parents, even just "Ireland" | A birth `event` for each parent who is in the tree, with the country as its place. Otherwise a fact about the child |
| An age | A birth year, as "about 1880", when nothing better is known |
| Work, school, military service | An `event` if it has a date or place, otherwise a fact |
| Names of relatives, witnesses, informants, neighbours from home | `document_people` if they're ours. If not, the transcript and a `research_log` lead |
| Address, farm, parish, ship, file or page number | The event's wording, or `locator` and `quote` on `claim_evidence` |

- **A dated or placed fact is an event.** Use `person_facts` only for what has neither, such as looks, habits or character. If both help, share one claim between them.
- **Set `place_id`, not just the wording.** "Born in Ohio" in a claim, with no place on the event, is invisible to the map.
- **Every new place needs `lat`, `lng` and `precision`.** Look the coordinates up and check which side of the ocean they're on. Precision is what the record supports: `town` (also a farm, lake or cemetery), `county`, `region` (a state, or somewhere vague) or `country`. For "Wisconsin", save Wisconsin as a `region` with a point near its middle. Don't pick a town. The map draws it as a wide area.
- **Name places as "Town, State"** or "Town, Province", so the map can tell that a town lies inside its state. Set `country`. Put the name used at the time in `historical_jurisdiction`. Search `places` before adding one.
- **Set `date_from` and `date_to` as well as `date_text`.** A year alone is 1 January to 31 December. "By 1935" is that year. If there's really no date, leave them empty.
- **Being somewhere isn't living there.** Put "visit", "vacation" or "trip" in the kind, and the map won't count it as a move. The owner only wants major moves on the map, so don't ask about vacations or save an event for one. If a record of a trip matters for another reason, keep it with the document.
- **Every move gets a short story.** The map plays them one by one. Put it on the event that first shows them in the new place, or on the "came to …" event if there is one:
  - `why_moved`, up to 400 characters: who, and why they went, as far as the records say. Separate what's recorded from what's likely ("no record says why, but …"). A new record that explains a move means rewriting this.
  - `world_then`, up to 300 characters: one or two well-known things from that time, close to their lives if you can. Check dates and figures first, without family names in the search. This is background, so never write it as their reason.
  - When a household moves together, one event with a story is enough.
- **Save doubt in the grade.** A `possible` place still goes on the map, drawn as a dotted line.

**Before finishing,** run `check`. Anything under `look_again` is a place, date or position you left out, or something that doesn’t fit what’s saved, such as a second birth, a death before the birth, or a date that differs from its words: go back to the record for it. After `save`, run `gaps` for each person you touched. If a gap is still open because the record doesn't say, that's fine: put it in `research_log` with the record that might.

**Living people:** The owner allows research on living relatives, because the archive is private to the family. Look for what shows where they lived and what they did: work, school, moves, weddings. Work history matters mainly for places and dates, so keep job details short. Use public pages, and skip people-search and address-lookup sites. Never save addresses, phone numbers or email addresses. Set `living_status`. Never send family details to an outside service beyond the search itself.

## Two languages

The app is in English and Indonesian, because some of the family read Indonesian first. **Anything you write that shows in the app needs both, in the same piece of work.** Write the Indonesian yourself. Never send family text to a translation service.

**Before finishing any research or saving,** run `node tools/family.mjs untranslated`. Both lists should be empty when you stop:

- `to_indonesian`: English in the app with no Indonesian yet, such as life stories, titles, stories, moves, events and findings. Write the translations to a file outside the repository as `[{"from": "the exact English", "to": "…"}]`, then `translate <file>`. `save` also says how many are left. If you change the English, its translation stops showing until there's a new one.
- `to_english`: what family wrote in Indonesian that nobody has put into English. It's also in `queue`, as `told_in_indonesian`. For each one:
  1. Put the English in the document's `translation` with `save`. For an answer to a question, translate only the answer. Never change the `transcript`: their own words are the source. A title typed in Indonesian becomes English in `title`, and the Indonesian goes in with `translate`.
  2. Read it for facts like any other source, as in [the checklist](#take-everything-out-of-a-record-the-first-time): people, dates, places, moves. Save them as claims in English, with the document as evidence and the Indonesian words as the `quote`. Then clear `to_read`.
  3. Ask when a word leaves it open. *Kakak* and *adik* say older or younger, not brother or sister. *Saudara* can be a sibling or any relative. *Om*, *tante*, *oma* and *opa* may be used for people who aren't related.
  4. Add the Indonesian for its `translation` too: `{"from": "<the English translation>", "to": ""}`. Empty means the reader already has the original.

How to write it: warm, plain Indonesian, as you'd tell an older relative. *Anda* for the reader, *dia* or *beliau* for people. Keep the same certainty (`probable` is “kemungkinan besar”). Leave names, places, and quotes from records as they are.

**The app's own words** go through `t()`, with the English as the key and the Indonesian in `lib/indonesian.ts`. Where there's no `t` yet, such as a list at the top of a file, use `mark()` and call `t()` where it's shown. `npm test` fails on any text that skips this. A sentence the database builds from names and dates needs a rule in `lib/i18n.ts`.

## Tools

### Family data: `node tools/family.mjs`

Set `FAMILY_API` to `https://<your project>.supabase.co/functions/v1` first.

This is the way to read and save, and needs no SQL. Run it alone for the commands. It can add and correct, but not delete. Each save works completely or not at all, and is recorded with what was there before.

Write changes to a file outside the repository, run `check`, then `save`:

```json
{
  "note": "What was saved and why. The owner sees this in the app.",
  "changes": [
    { "add": "documents", "as": "doc", "row": { "repository_id": "<id>", "kind": "census", "title": "…", "citation": "…", "originality": "original", "independence_group": "…", "rights": "…", "transcript": "…", "review_status": "accepted" } },
    { "add": "claims", "as": "birth", "row": { "statement": "…", "grade": "probable", "rationale": "…" } },
    { "add": "claim_evidence", "row": { "claim_id": "$birth", "document_id": "$doc", "stance": "supports", "directness": "direct", "quote": "…" } },
    { "add": "places", "as": "town", "row": { "name": "Town, State", "country": "…", "lat": 0.0, "lng": 0.0, "precision": "town" } },
    { "add": "events", "as": "born", "row": { "kind": "birth", "date_text": "about 1880", "date_from": "1880-01-01", "date_to": "1880-12-31", "place_id": "$town", "claim_id": "$birth" } },
    { "add": "event_people", "row": { "event_id": "$born", "person_id": "<id>", "role": "subject" } },
    { "add": "document_people", "row": { "document_id": "$doc", "person_id": "<id>", "role": "subject" } },
    { "edit": "people", "key": { "id": "<id>" }, "set": { "bio_md": "…" } }
  ]
}
```

- `"as": "doc"` names a new record, and `"$doc"` is its id in later changes.
- `key` is the full primary key. Some tables have more than one column in it: `claim_evidence` is `claim_id` and `document_id`.
- Before adding, look at a similar saved record with `document` or `read`, and use the same wording for `originality`, `directness`, `role` and `rights`. Reuse places and repositories that exist.
- To undo a save, the owner can open it under Documents → What changed. It goes back whole, or not at all if anything in it has changed since. For part of a save, read its rows in `changes` and save the `before` values. Removing an added record is a delete: ask the owner.
- Family also edit by hand in the app. What they say is saved like any other source, as a document with `told_in_app` set, and never overwrites a record. When a record disagrees, or someone reports a mistake, it appears in `todo`, and the owner settles it under Documents → What changed. A record that decides it is worth looking for. `gaps` also lists the places they typed that still need coordinates, and the life stories to rewrite (`bio_stale`, which clears itself when `bio_md` changes).
- **“Read the queue”.** Family add photos, papers and memories in the app, and the research helper asks them short questions. `queue` lists what hasn't been read (`documents.to_read`), who is marked in it (`at` is where on the page, from the top left), and their answers. Read each one as you would any record, using the answers as leads: check them against the page. Then set `to_read` to false, and `used` to true on the `helper_questions` you took into account. A memory stays in the teller's words: never edit its transcript. Save facts from it as claims, with the memory as evidence.
- **A photo dated by age.** `documents.aged` and `aged_person_id` say how old someone in it was. If `date_text` is empty, their birthday is what’s missing: save it, and the photo gets its year in the same save.
- **Recordings.** Family record talks and stories under “Record family stories”, or add a recording, transcript or any other file. They come as a document of kind `interview`, and `queue` lists its `files`. For each one:
  1. `file <document id> <page> <save as>` fetches it, to a place outside the repository. Read any notes or transcript they sent first: they give names, spellings and who is speaking.
  2. Write down the sound with `tools/transcribe.py` (setup is at its top). It runs on this machine, about as long as the recording lasts, so start it in the background. Never send a recording to a transcription service. Give it `--speakers`, `--language id` if the talk is in Indonesian, and `--names` with the family’s names and places.
  3. The voices come out as A, B and C. Say who each is only if they give their name or it’s clear from what’s said. Check it against the tree. Names, numbers and words marked (?) are often heard wrong, so an odd name is a question for the family, not a new person.
  4. Save it as the document’s `transcript`, with who speaks and the time of each turn, and the English of anything in Indonesian as `translation`. Tidy false starts if it helps, but never what was meant. Then take everything out of it as from any record, with the time as the `locator`, and clear `to_read`.
  5. What a talk leaves open becomes a `helper_questions` row about the person. It then shows to whoever talks with them next.
- Still unsure, and family might know? Add a `helper_questions` row with a `question` and the `document_id` or `person_id` it's about. It goes to whoever added the document, or to everyone who can edit. Family see one at a time, on the first screen, and yours come before the app's own, so make it specific and easy to answer in a few words. If it's about one page of several, set `page`. One clear question each, three at most for one document, and never ask for an address, phone number or email address. `unknown` means nobody should be asked that again.
- Log every search in `research_log`, also when nothing turned up: `question`, `query`, `coverage`, `outcome`, `next_step`. When a question is settled, set its `next_step` to null.

### When a record is behind a wall

Some records can't be reached from a cloud session: films marked with a camera and a key, sites that refuse automated reading, papers held only in a courthouse. Never let one of these drop. Add it to the pull list instead, as a `research_log` row whose `next_step` begins with `GO AND GET`, then where, then what to ask for:

```
GO AND GET (FamilySearch centre or affiliate library) — "Declarations of intention v. 1-3, 1907-1930", image group (DGS) 0000000, film 0000000 items 1-3. Look for the surname and its misspellings
GO AND GET (the owner, online at home) — Find a Grave: the memorial number in the research log, then through to the parents
```

Write each one so it stands alone: the exact film, volume or collection, the names and spellings to look for, and what a right match would show. The owner may be reading it to a librarian, or working through it on a phone, months from now, without the rest of the conversation.

`node tools/family.mjs pulls` lists them. Run it when the owner is somewhere with access, when they ask what's outstanding, and before suggesting a trip. When one comes back answered, replace its `next_step` with what to do next, or null if it's settled.

### Pictures

`node tools/family.mjs picture <document id> <page> <image> [original.pdf]` stores the original unchanged, plus a light copy for phones. Save the document first. If the owner sends a picture again, check whether it's already stored.

### The key

One key covers both. In a cloud session the environment adds it as the `X-Upload-Key` header for the Supabase host, so you never see it and must not add it yourself.

If you get a 401, the key is missing, switched off, older than 90 days, or for pictures only. Then:

1. Ask the owner to open the app, then Documents, then Keys, make a data key, copy it, and say when that's done.
2. Only then open the secure form with `request_credential` (host: your Supabase project's, header `X-Upload-Key`, no prefix).

Don't work around it. Never open up storage or loosen an access rule to get data in, even briefly.

### Supabase and Vercel connectors

Use these for what the tool can't do: database changes, functions, logs, approved deletes. Each step may need the owner's approval. Find the project ids with the connectors' list tools. Both must stay within the free plans.

### Research sites

| Works for you | The owner has to open it |
|---|---|
| WikiTree API, Chronicling America, 1950 census (National Archives) | FamilySearch, Geneanet (refuse automated reading) |
| Web search | Digitalarkivet (its rules bar AI agents, even though the network allows it), Find a Grave, Geni |

FamilySearch is the most useful one, so prepare searches for the owner to run there. If a site refuses you, stop and hand it over.

### The genealogy skill

`.claude/skills/genealogy-research/` is an unchanged copy of <https://github.com/sliday/genealogy-research> (MIT). `SOURCE.md` there gives the version. Open its regional guides as needed, such as `nordic-baltic-sources.md` and `north-america-sources.md`. Here, these rules come before the skill's:

- The database replaces its case folders, registers and trackers. Don't create those files in this repository.
- Its Python helpers are for scans and GEDCOM files. Keep their input and output outside the repository.

## The app

Next.js App Router, Tailwind, GSAP and Supabase. Pushing to `main` puts it live through Vercel, so check first and confirm the deployment is ready afterwards. Don't open pull requests unless asked.

| Path | What it is |
|---|---|
| `app/`, `components/` | Tree, map, person sheet, documents, keys page |
| `lib/layout.ts` | Places the tree: the signed-in person beside their husband or wife, each with their own ancestors above. All their parents stand close together, so the first screen of a phone shows both sets, and older generations fan out from there. The start is `members.person_id`, or the owner's if that's empty |
| `lib/journeys.ts` | Works out who was where and each move, from events and children's births, and groups moves into the pages of the map's story |
| `lib/globe.ts` | H3 hexagons, the globe, and the flights between views. The map calls no outside map service, so nobody else learns the family's places |
| `lib/outline.ts`, `lib/land.json`, `public/land.json` | Draws coasts and borders fast enough for a phone: points are prepared once, and what's off screen or too small to see is skipped. The rough coast comes with the page and the detailed one follows. Both are made from world-atlas and us-atlas (ISC) |
| `lib/borders.ts`, `public/borders/` | The world's inland borders as they were, one file per year, so a place shows in the country it was in at the time. Made from historical-basemaps (**GPL-3.0**), so the files are never committed: each build makes them when `HISTORICAL_BORDERS=1` is set, as it is on Vercel. Without them the map leaves these borders out. Served by this app, never fetched from outside. A border the source is unsure of is drawn fainter and dashed |
| `tools/borders.mjs` | Builds all the outlines (about a minute). Phones keep them for good, so after changing a file, raise the `?v=` where it's fetched |
| `lib/data.ts`, `lib/types.ts` | What each page loads, and its shapes. The tree gets only what it draws (`loadTree`). Life stories and documents follow (`loadDetails`) |
| `app/changes/`, `lib/history.ts`, `components/Undo.tsx` | “What changed”: who changed what, what was there before, and undo. The owner sees everyone's changes, an editor their own. It's a record, so it's plain lines with one sentence each, and details on request. Cards are only for what needs a tap or an answer |
| `components/EditPerson.tsx`, `components/Settle.tsx`, `app/people/actions.ts` | Editing by hand: one question at a time from a person's page, with the everyday choices first and the rare ones under “More”, and the answers the owner settles. The rules are in the database, in `0014_edit_by_hand.sql`, and `0023_fix_a_parent.sql` for a wrong parent or a half-brother or half-sister, `0024_what_happened.sql` for what became of a marriage, `0026_two_people.sql` for splitting one record into two, and `0027_same_person.sql` for joining two (`components/Join.tsx`). A new column or table that points at a person needs adding to `join_people` and `split_person`, or joining will be refused |
| `lib/stale.ts`, `lib/kept.ts`, `components/Problem.tsx` | After an update, a page that was already open can’t save. This says so, instead of blaming the connection, and loading it again keeps or sends what was typed. Any new call to a server action needs `whyNot` in its `catch` |
| `app/add/`, `components/NewDocument.tsx`, `components/PhotoPeople.tsx`, `lib/upload.ts` | Adding a photo or paper from the phone, and saying who's in it. The document is saved first and its pages join the same save, so a try that stops halfway can carry on. Under “More”, whoever added it can replace a picture (`components/ReplacePicture.tsx`, `0020_replace_picture.sql`) or remove a photo (`components/RemovePhoto.tsx`, `0025_remove_photo.sql`). Notes that only describe the photo go with it. It’s refused when an event, parent or other fact in the tree rests on the photo. Undo brings back everything, so the picture itself stays in storage |
| `app/documents/[id]/who/`, `components/WhoIsIt.tsx`, `components/Kin.tsx`, `lib/who.ts`, `lib/taken.ts` | After a photo is added: “Who is this?” for one face at a time, then when it was taken, by year or by someone’s age. All of it joins the photo’s save, so one undo takes back everything. “I don’t know” becomes a question for the rest of the family (`helper_questions.topic` `face` and `taken`). The camera’s date is only offered, because it may be a picture of an old print. The rules are in `0021_who_and_when.sql` |
| `components/Relatives.tsx` | The family on a person’s page. Going to someone’s page is the main thing people do there, so a whole row is one tap. Evidence and fixes stay in one quiet line under each group |
| `components/PortraitPicker.tsx`, `components/TreePhoto.tsx` | The round photo above a name on the tree: drag and pinch a photo in the circle. It opens by itself after someone adds a photo of one person who has none. The card on the tree also offers photos already here, taking turns with the questions (`loadFaces` in `lib/helper.ts`) |
| `lib/faces.ts`, `lib/face-net.ts`, `lib/faces.worker.ts`, `public/faces/` | Finds where the faces are in a photo, so the circle starts there and a gravestone is never offered. It runs on the phone, and no photo is sent anywhere. |
| `lib/face-print.ts`, `app/add/faces.ts`, `components/FaceOk.tsx`, `public/faces/sface.bin` | Recognising people in photos. The phone turns a face into 128 numbers, and the database says who it’s like. The rules, in `0022_recognise.sql`: only living adults who’ve said yes, or who told the owner so if they don’t use the app; never a child, and never from a childhood photo; a person always confirms, and one Yes covers the whole photo; the numbers can’t be read by anyone through the app and stay out of `changes`, so deleting them really deletes them. Keep it that way: never add a way to read them, and never put names on faces without a tap. `tools/faces.py` makes the model files, and `tools/mix.wat` is the source of the fast loop |
| `components/Helper.tsx`, `lib/helper.ts` | The research helper's questions, one at a time: a card on the tree, and on the document's own page. Skipping rests a question for a week on that phone, and “I don’t know” passes it to someone else. The set questions and their order are in `0019_one_question.sql` |
| `components/FindPerson.tsx`, `lib/search.ts` | “Find” on the tree: anyone by any part of any of their names, with near spellings when nothing matches as typed. It opens people the tree isn’t drawing too |
| `app/documents/`, `components/DocumentList.tsx` | Every document: search by name, place, year or title, and a button for each kind. It remembers what was looked for while a document is open. “Not ours” and what family told the app are folded away |
| `components/AddMenu.tsx`, `components/More.tsx` | Keeping pages simple: one “Add” for everything family can add, the same on the tree and under Documents, and “More” for what's only needed now and then. Put new things there before adding another button |
| `app/talk/`, `components/Talk.tsx`, `components/Recorder.tsx`, `lib/talk.ts`, `lib/takes.ts` | Recording family stories: what to talk about, together or alone, and sending the files. A recording is kept on the phone every few seconds until it’s sent, so a closed page doesn’t lose it. The rules are in `0018_talks.sql` |
| `tools/transcribe.py` | Turns a recording into text with who’s speaking, on this machine |
| `components/Memory.tsx` | A memory in someone's own words. Only whoever wrote it down, or the owner, can change it |
| `lib/i18n.ts`, `lib/indonesian.ts`, `lib/lang.ts`, `components/Lang.tsx` | The two languages: `t()`, dates, sentences from the database, and the switch. The phone’s choice comes first, then `members.language`, then the phone’s own setting |
| `app/mcp/`, `lib/connector.ts` | The family tree connection (MCP), for a member's own Claude in any Claude app. It acts as whoever signed in, so the database's rules apply, and saves go through `save_with_claude` under their name (`0017_connect_claude.sql`). What it tells Claude is in `lib/connector-rules.ts`, a short version of this file: after changing a research or saving rule here, change it there too. Its `checklist` topic reads “Take everything out of a record the first time” from here by its heading. `lib/preview.mjs` says in plain words what a save would do |
| `app/claude/`, `app/oauth/consent/`, `lib/claude.ts` | How to connect, saying yes, and disconnecting. Sign-in is Supabase's OAuth server, set to `/oauth/consent` with dynamic registration on. Only Claude's own return address is ever approved |
| `lib/research.mjs` | How the tree is read for research: `person`, `gaps`, `queue` and the rest. Shared by `tools/family.mjs` and the connection, so both give the same answers. `gaps` asks `lib/journeys.ts` what counts as a move, so it and the map can’t disagree |
| `lib/translate.ts` | Puts saved translations into what a page loaded. They’re kept by a fingerprint of the English, in `translations` |
| `tools/check-private.mjs`, `.githooks/` | Stops a push that has family names or places in it |
| `tools/check-words.mjs` | Finds text that isn’t in Indonesian. Part of `npm test` |
| `lib/scan.ts` | Pictures and light copies made in the browser |
| `app/picture/route.ts` | Lasting addresses for private pictures, so phones can keep them. Storage decides who may see each one |
| `proxy.ts`, `lib/supabase-server.ts` | Sign-in and membership checks |
| `supabase/migrations/` | Database, in order. Never edit one that has been applied: add another |
| `supabase/functions/` | The picture and family data APIs. Pushing doesn't deploy these: use the Supabase connector, with JWT checking off, because they check the key themselves |

- `npm run typecheck`, `npm run build` and `npm test` must pass. `npm test` runs every check at once: it runs all migrations in a throwaway database, tries to misuse the save function, and checks history, undo, every edit by hand, photos, memories, the helper's questions and languages. It also fails if any of the app's words have no Indonesian.
- Look at interface changes in a real browser at phone size (Chromium with Playwright) and tap through them. The app needs a sign-in, so run it against a small fake Supabase server with made-up people. There isn't one in the repository.
- The app never writes to a family table directly: members have no right to. Each kind of change is a database function that checks the role, records before and after in `changes`, and returns the save's number for the Undo button. See `0013_history_and_undo.sql`. A new kind of edit needs its own function and tests.
- The app is invite-only. Every table needs row-level security, and the storage buckets stay private.
- The look: evergreen colours from the theme, Familjen Grotesk for the interface, Literata for reading. Plain words, large touch targets, and respect for reduced motion.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
