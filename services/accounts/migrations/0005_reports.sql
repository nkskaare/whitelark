-- Reports on shared routes and those who share them (src/reports.ts). What came of them is with the route and the person.
-- About a route, or a person (their account). One per account and route or person; "user" is null for one without an account.
-- open: 0 once dealt with. counts: whether it is one of the three; not without an account, nor again after a moderator has
-- looked. told: the moderators had a mail about it.
create table "reports" ("id" text not null primary key, "route" text references "shared" ("id") on delete cascade, "person" text references "user" ("id") on delete cascade, "user" text references "user" ("id") on delete cascade, "reason" text not null, "note" text, "at" integer not null, "open" integer not null default 1, "counts" integer not null, "told" integer not null default 0, check (("route" is null) <> ("person" is null)));
create unique index "reports_route_user" on "reports" ("route", "user");
create unique index "reports_person_user" on "reports" ("person", "user");
create index "reports_user" on "reports" ("user");
create index "reports_open" on "reports" ("open", "told");
