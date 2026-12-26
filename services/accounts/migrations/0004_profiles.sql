-- The tag and avatar an account has picked (src/profiles.ts), to be shown to others. Gone with the account.
-- tag: small letters only, so "unique" needs no more. The avatar is a symbol on a colour (names from
-- packages/core/src/profile.ts) or a picture (a small JPEG as a data URL), never both.
create table "profiles" ("user" text not null primary key references "user" ("id") on delete cascade, "tag" text unique, "symbol" text, "colour" text, "picture" text);
