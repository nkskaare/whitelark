-- The tag and avatar an account has picked (src/profiles.ts), to be shown to others. Gone with the account.
-- tag: small letters only, so "unique" needs no more. The avatar is a symbol on a colour (names from
-- packages/core/src/profile.ts) or a picture (a small JPEG as a data URL), never both.
-- state: null, 'hidden' (others don't see the tag and avatar, by three reports) or 'removed' (by a moderator, until a new tag
-- is picked). public: the id others know a person by. strikes: routes hidden or taken down. stopped: 1 when they can't share.
create table "profiles" ("user" text not null primary key references "user" ("id") on delete cascade, "tag" text unique, "symbol" text, "colour" text, "picture" text, "state" text, "public" text, "strikes" integer not null default 0, "stopped" integer not null default 0);
create unique index "profiles_public" on "profiles" ("public");
