// The app's one query client (TanStack Query, docs/PLAN-query.md): what the app loads, by key, held in memory. The
// storage under it stays ours: tiles, core files and the last manifest in the Cache API (conditions.ts), map packs in
// OPFS. Each kind of data has its query next to the code that loads it (`manifestQuery` in conditions.ts, …).
import { QueryCache, QueryClient } from '@tanstack/react-query';
import { requestFailed } from '../log/log';

export const queryClient = new QueryClient({
  // Every query that failed, in one place. Only the kind of data (the key's first word): the rest of a key can be what was
  // searched for, or where.
  queryCache: new QueryCache({
    onError: (err, query) => requestFailed('data did not load', { part: String(query.queryKey[0]), err }),
  }),
  defaultOptions: {
    queries: {
      // Our fetchers answer from the Cache API when offline, so they run whatever the browser says about the network
      // (and the native app's navigator.onLine is not always right).
      networkMode: 'always',
      // A failed or missing answer is asked again on the next refresh, not at once (as before).
      retry: false,
      // Answers hold large grids: comparing them deeply costs more than it saves. Keys say when something changed;
      // a query that should keep an equal answer says how (the manifest: by generatedAt).
      structuralSharing: false,
      // Only the queries that refreshed on coming back to the app do so (the manifest, the stations).
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});
