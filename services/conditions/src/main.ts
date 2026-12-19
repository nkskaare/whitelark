// Entry point: the builder, which makes everything ahead and writes it to the store. Nothing reaches it: the Worker
// (services/edge) serves what it writes, from the bucket.
import { createContext } from './shared/context';
import { startBuilder } from './builder';

const ctx = createContext();
if ('ensureBucket' in ctx.store) await (ctx.store as { ensureBucket(): Promise<void> }).ensureBucket();
startBuilder(ctx);
