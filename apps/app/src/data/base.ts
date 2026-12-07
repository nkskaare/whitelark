// Where condition bundles and map packs are downloaded from. Empty: same origin as the app (browser dev).
// The native build sets VITE_DATA_BASE (see .env.native), because its app shell is served from inside the app.
export const DATA_BASE: string = import.meta.env.VITE_DATA_BASE ?? '';
