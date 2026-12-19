---
infra:
  note: The conditions API (the service conditions-api, port 5201) is gone; the Worker now answers the whole /api, the point card's cells and the weather stations included, and the conditions service is only the builder. Remove conditions-api from any Compose file of your own, and point anything that used port 5201 at the Worker (8787). The Worker passes /api/wind on to WIND_ORIGIN when it is set. Kept places and tiles made on request are gone - there is no weather outside the built regions. Cutting cells needs more CPU than Workers' free plan gives, so a deployed Worker needs Workers Paid.
  manual: true
---
- The local wind model is hidden where no wind service runs.
