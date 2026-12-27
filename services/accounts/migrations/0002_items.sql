-- What people sync: routes, saved views and settings (src/items.ts). Gone with the account.
-- rev: goes up by one with each change to a user's items. at: when it was edited, by the device's clock (ms).
-- session: the session that wrote it last. body: JSON, null when deleted; last, so that reading the rest skips it.
create table "items" ("user" text not null references "user" ("id") on delete cascade, "kind" text not null, "id" text not null, "rev" integer not null, "deleted" integer not null, "at" integer not null, "session" text not null, "size" integer not null, "body" text, primary key ("user", "kind", "id"));
create unique index "items_user_rev" on "items" ("user", "rev", "size");
-- Counting the hearts of one route without reading everyone's items.
create index "items_hearts" on "items" ("id") where "kind" = 'heart' and "deleted" = 0;
