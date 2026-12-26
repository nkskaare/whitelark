-- Counting the hearts of one route (src/items.ts, `hearts`) without reading everyone's items.
create index "items_hearts" on "items" ("id") where "kind" = 'heart' and "deleted" = 0;
