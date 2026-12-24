// Entry point: the builder, which makes everything ahead and writes it to the store. Nothing reaches it: the Worker
// (services/edge) serves what it writes, from the bucket.
import { createContext } from './shared/context';
import { startBuilder } from './builder';
import { onNotice } from '@whitelark/adapters';
import { logUncaught } from '@whitelark/log/node';
import { log } from './shared/log';

logUncaught(log);
onNotice((message, about) => log.warn(message, about));

const ctx = createContext();
if ('ensureBucket' in ctx.store) await (ctx.store as { ensureBucket(): Promise<void> }).ensureBucket();
startBuilder(ctx);
