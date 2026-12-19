---
infra:
  note: The tile cache is gone (the services tiles and tiles-origin, VITE_TILES_URL), so map tiles come straight from each provider. A new worker service runs the Worker locally (port 8787) and serves our prebuilt map tile sets from the bucket API_S3_* names. The Worker now reads its bucket over the S3 API, so before its next deploy set the secrets S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY with a read-only token (services/edge/README.md). pnpm tilesets:upload goes to the local bucket unless given --remote, which reads REMOTE_S3_* (formerly R2_*) from infra/.env.
  manual: true
---
