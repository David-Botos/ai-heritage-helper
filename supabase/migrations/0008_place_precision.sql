-- How exactly a place is known. The map draws a country as a wide pale area, never as a point.
-- 'town' also covers anything smaller, such as a farm, a lake or a cemetery.
alter table places add column precision text check (precision in ('town','county','region','country'));
alter table places add constraint places_on_the_map check (
  (lat is null) = (lng is null) and (lat is null or precision is not null)
  and (lat is null or (lat between -90 and 90 and lng between -180 and 180))
);
