alter table public.documents add column iiif_url text;
comment on column public.documents.iiif_url is 'IIIF image base URL when the archive serves the scan itself, so it need not use Storage quota';
