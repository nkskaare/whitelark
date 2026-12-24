// The builder's log (packages/log): JSON lines in Docker, readable in a terminal, the level from LOG_LEVEL. A tile's
// number may be in it: the builder works through whole countries, for nobody in particular.
import { nodeLogger } from '@whitelark/log/node';

export const log = nodeLogger({
  service: 'conditions',
  version: process.env.WHITELARK_VERSION || undefined,
  allow: ['tile'],
});
