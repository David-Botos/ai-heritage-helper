export type Grade = "proven" | "probable" | "possible" | "unresolved" | "disproven";
export type Review = "lead" | "accepted" | "rejected";
export type Evidence = { stance: string; quote: string | null; document: { id: string; title: string } | null };
/** The tree leaves out the reasoning and evidence. A full profile has them. */
export type Claim = { id: string; statement: string; grade: Grade; rationale?: string | null; claim_evidence?: Evidence[] };
export type Person = {
  id: string; display_name: string; living_status: "living" | "deceased" | "unknown"; bio_md: string | null; bio_stale: boolean; portrait: string | null;
  person_names: { id: string; kind: string; surname: string | null; as_written: string | null; claim: Claim | null }[];
  event_people: { role: string; event: { id: string; kind: string; date_text: string | null; date_from: string | null; place: { name: string } | null; claim: Claim | null } | null }[];
  originals: Original[];
};
/** What the editing forms need: who and what is already saved, and how this person's birth and death read now. */
export type LifeEvent = { id: string; date_text: string | null; place_id: string | null; place: string | null };
export type Editing = { people: { id: string; name: string; also: string[]; note?: string }[]; places: { id: string; name: string }[]; birth: LifeEvent | null; death: LifeEvent | null };
/** What the research helper wants to know. A “birth” question is answered with the birthday form. */
export type HelperQuestion = { id: string; document_id: string | null; person_id: string | null; question: string; topic: string | null; /** The page it’s about, if it matters which. */ page: number | null; /** Which face, for topic “face”. */ spot: { x: number; y: number; w: number; h: number } | null; about?: string; /** What to show beside it. */ pictures: string[] };
/** Someone with no photo on the tree, and the photos they’re in. `spot` is where they’ve been marked. */
export type FaceTurn = { id: string; who: { id: string; name: string }; photos: { document: string; alone: boolean; spot: { page: number; x: number; y: number } | null; pages: { url: string; bucket: string; path: string }[] }[] };
export type MemoryRow = { id: string; transcript: string; translation: string | null; memory_by: string; uploaded_by: string | null };
/** Something for the owner to settle. `was` is what the tree says, when a record disagrees with what someone told us. */
export type Question = { id: string; kind: "which" | "wrong" | "same"; person_id: string; /** For “same”: who they might be. */ other_id: string | null; question: string; said: string; was: string | null; /** Null when it’s you. */ who: string | null };
/** Someone as the tree draws them. Of their events, only birth and death. */
export type TreePerson = Pick<Person, "id" | "display_name" | "living_status" | "portrait"> & {
  person_names: { kind: string; surname: string | null; as_written: string | null }[];
  event_people: { event: { kind: string; date_text: string | null; date_from: string | null } | null }[];
};
/** By person id. */
export type Details = Record<string, Pick<Person, "bio_md" | "originals">>;
/** A document as a person’s page shows it. `thumb` is null when no picture has been added. */
export type Original = { id: string; title: string; kind: string; date_text: string | null; thumb: string | null; ratio: number | null; pages: number; to_read: boolean; story_title: string | null; story: string | null };
/** `wed` and `split`: when they married and divorced, if there's an event for it. `gone`: which of the two have died, and when. */
export type Partnership = { person_a: string; person_b: string; kind: string; claim: Claim | null; wed?: When; split?: When; gone?: (When & { id: string })[] };
export type When = { text: string | null; from: string | null; /** The event, for a wedding or divorce. */ id?: string };
/** Something known about a person that could belong to someone else instead. See split_person. */
export type Piece = { t: "name" | "event" | "fact" | "document" | "parent" | "child" | "partner" | "close"; id: string; text: string; note?: string; /** Children who go along with this parent. */ along?: string[] };
/** Close to the family, but not by blood or marriage. The claim says how. */
export type Tie = { person_id: string; close_to_id: string; kind: string; claim: Claim | null };
export type Fact = { basis: "stated" | "inferred"; sort: number; claim: Claim | null };
export type Link = { parent_id: string; child_id: string; claim: Claim | null };
export type DocFile = { id?: string; name?: string | null; page: number; bucket: string; object_path: string; mime: string; width: number | null; height: number | null };
/** Ask for these columns wherever <DocNotes> is shown. */
export const DOC_NOTES = "story_title,story,transcript,translation,claim_evidence(stance,quote,claim:claims(id,statement,grade)),document_people(role,person:people(id,display_name))";
export type DocNotesData = {
  story_title: string | null; story: string | null; transcript: string | null; translation: string | null;
  claim_evidence: { stance: string; quote: string | null; claim: { id: string; statement: string; grade: Grade } | null }[];
  document_people: { role: string | null; file_id?: string | null; region?: { x: number; y: number } | null; person: { id: string; display_name: string } | null }[];
};
/** A row on the Documents page. `shelf` is where it belongs there, and `group` which button shows it. */
export type ListedDoc = { id: string; title: string; kind: string; date_text: string | null; story_title: string | null; to_read: boolean; place: string | null; thumb: string | null; people: string[]; /** Their other names, only for searching. */ also: string[]; shelf: "lead" | "archive" | "rejected" | "told"; group: string };
export type Doc = DocNotesData & {
  id: string; kind: string; title: string; date_text: string | null; citation: string; source_url: string | null; iiif_url: string | null;
  rights: string; review_status: Review; review_note: string | null;
  told_in_app: boolean; to_read: boolean; memory_by: string | null; uploaded_by: string | null; /** How old someone in the photo was, if that’s how it’s dated. */ aged: number | null; place: { name: string } | null; document_files: DocFile[];
};
