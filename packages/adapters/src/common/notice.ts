// What an adapter has to say when it carries on anyway: a wait, something left out. The adapters don't log; a service
// connects this to its own log (packages/log).
type Notice = { source: string; reason: string };
let listener: ((message: string, about: Notice) => void) | undefined;

/** Hear the adapters' notices. One listener per program. */
export const onNotice = (f: typeof listener) => void (listener = f);
export const notice = (message: string, about: Notice) => listener?.(message, about);
