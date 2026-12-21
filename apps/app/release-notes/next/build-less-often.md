---
infra:
  note: The builder can build a model less often than its runs come, with BUILD_MIN_HOURS in infra/.env (met-nordic:3 builds every third hourly MET Nordic run). Unset, it builds every new run as before. Worth setting where a MET Nordic run takes more than about 45 minutes to build (infra/README.md, "A small machine").
---
- Self-hosting: the builder can build a weather model less often, for small machines that can't keep up with MET Nordic's hourly runs.
