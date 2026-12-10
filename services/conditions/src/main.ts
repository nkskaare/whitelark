// Entry point. ROLE=api: the API only (several copies behind a load balancer). ROLE=builder: the builder only (one).
// ROLE=all (default): both in one process, for one machine and for development.
import { createContext } from './shared/context';
import { startApi } from './api';
import { startBuilder } from './builder';

const role = process.env.ROLE ?? 'all';
const ctx = createContext();
if ('ensureBucket' in ctx.store) await (ctx.store as { ensureBucket(): Promise<void> }).ensureBucket();
if (role === 'api' || role === 'all') startApi(ctx);
if (role === 'builder' || role === 'all') startBuilder(ctx);
