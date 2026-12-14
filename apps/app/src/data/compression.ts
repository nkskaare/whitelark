// The app's compression (core's Compression interface, packages/core/src/compression.ts): what the conditions service
// and the bundle pack their files with. Another algorithm is one change here and one in the service
// (services/conditions/src/shared/compression.ts) and ingest.
import { streamGzip, type Compression } from '@whitelark/core';

export const compression: Compression = streamGzip;
