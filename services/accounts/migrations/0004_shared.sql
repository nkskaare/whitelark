-- Routes people share (src/shared.ts): copies, apart from their own in "items". Gone with the account.
-- origin: the user's own route it was made from; one shared copy each. meta, points: JSON.
-- state: null (as shared), 'hidden' (by three reports) or 'down' (by a moderator). why, note: what the author is told.
create table "shared" ("id" text not null primary key, "user" text not null references "user" ("id") on delete cascade, "origin" text not null, "name" text not null, "meta" text not null, "at" integer not null, "points" text not null, "state" text, "why" text, "note" text);
create unique index "shared_user_origin" on "shared" ("user", "origin");
-- The map squares a route goes through (packages/core/src/sharedRoute.ts, routeSquares), to find those in one.
create table "shared_squares" ("x" integer not null, "y" integer not null, "route" text not null references "shared" ("id") on delete cascade, primary key ("x", "y", "route")) without rowid;
create index "shared_squares_route" on "shared_squares" ("route");
