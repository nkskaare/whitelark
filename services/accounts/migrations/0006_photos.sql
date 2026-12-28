-- Photos on people's own routes (src/photos.ts); the pictures are in a bucket, under "key", which says nothing of whose they are.
-- id: the device's. hash: of both pictures. size: their bytes. facts: JSON (PhotoFacts in packages/core/src/routePhotos.ts).
-- state: only the scanner takes one out of 'waiting'.
create table "photos" ("key" text not null primary key, "user" text not null references "user" ("id") on delete cascade, "id" text not null, "route" text not null, "hash" text not null, "size" integer not null, "facts" text not null, "at" integer not null, "state" text not null default 'waiting' check ("state" in ('waiting', 'clear', 'refused')));
create unique index "photos_user_id" on "photos" ("user", "id");
create index "photos_waiting" on "photos" ("key") where "state" = 'waiting';
-- Photos the user deleted by themselves, so that their other devices delete them too, and none sends one again. Not those that went with a
-- route: the route's own deletion says it, and if the route comes back a device that still has them may send them again.
create table "photos_deleted" ("user" text not null references "user" ("id") on delete cascade, "id" text not null, primary key ("user", "id")) without rowid;
-- Pictures to take out of the bucket: at once (at: 0), or when an upload that began then didn't finish.
create table "photos_gone" ("key" text not null primary key, "at" integer not null) without rowid;
-- However a photo goes, by itself or with its account, its pictures follow. Upper case: Wrangler splits the file by these words.
CREATE TRIGGER "photos_deleted" AFTER DELETE ON "photos" BEGIN INSERT OR REPLACE INTO "photos_gone" ("key", "at") VALUES (OLD."key", 0); END;
-- And a photo goes with its route.
CREATE TRIGGER "photos_route_deleted" AFTER UPDATE OF "deleted" ON "items" WHEN NEW."kind" = 'route' AND NEW."deleted" = 1 BEGIN DELETE FROM "photos" WHERE "user" = NEW."user" AND "route" = NEW."id"; END;
