-- A small square face cut from one of the family's photos, kept in the private "derivatives" bucket.
alter table people add column portrait_path text, add column portrait_document_id uuid references documents on delete set null;
create index on people(portrait_document_id);
