# Notes for the next release

Each pull request that a user would notice adds one file here, named after the change (`austria-stations.md`): the
lines for users, in the app's plain words, one `- ` item each. Nothing else: the id, date and title come at release.

```md
- About 500 stations in Austria: GeoSphere Austria's 285 across the country, and Tirol's avalanche service's 220.
```

When a self-hosted stack needs more than new images, say so in front matter (`infra`, all optional):

```md
---
infra:
  refetch: [meteoswiss_icon_ch1, meteoswiss_icon_ch2]
  note: The Alps sync now covers Austria (43.2,1.5,49.5,16.8).
  manual: false
---
- Austria is a region of its own.
```

- `refetch`: Open-Meteo data sets whose sync box changed; the box deletes them and fetches them again.
- `note`: for self-hosters, shown in the GitHub release.
- `manual: true`: a step a script can't do (a new key in `infra/.env`, say); the box stays on the older version
  until it is done by hand. Explain the step in `note`.

`pnpm release` joins every file here (oldest first) into `../<id>.md` and deletes them. This README stays.
