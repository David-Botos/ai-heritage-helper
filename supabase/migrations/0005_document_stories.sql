-- What a document turned out to reveal, told for the family: a headline and a few short paragraphs.
alter table documents add column story_title text, add column story text;
alter table documents add constraint documents_story_has_title check (story is null or story_title is not null);
