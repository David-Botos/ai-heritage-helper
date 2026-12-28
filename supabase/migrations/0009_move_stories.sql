-- The map tells each move as a short story. These sit on the event that brought someone to a new place.
-- why_moved: why they went, as far as the records say. world_then: what was happening in the world, in one or two well-known facts.
alter table events add column why_moved text check (length(why_moved) between 1 and 400), add column world_then text check (length(world_then) between 1 and 300);
