// The signed-in user's shared routes (docs/PLAN-sharing.md): asked for online only, and changed on the server at once.
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import type { SharedRoute, ShareDraft, SharedWords } from '@whitelark/core';
import { client, getAccount, useAccount } from '../account/store';
import { queryClient } from '../data/query';

const sharedQuery = (email: string | undefined, ask: boolean) =>
  queryOptions({
    queryKey: ['shared', email],
    queryFn: email && ask ? () => client.shared('list') : skipToken,
    staleTime: 60_000,
    retry: false,
  });

/** The user's own shared routes; undefined when signed out, offline, or where routes can't be shared. */
export const useShared = (online: boolean): SharedRoute[] | undefined => useAnswer(online)?.routes;
/** The id others know the user by, with their hearts and badges, once they have shared something. */
export const useOwn = (online: boolean) => useAnswer(online)?.own;
/** Whether the user looks after everyone's shared routes. */
export const useModerator = (online: boolean) => !!useAnswer(online)?.moderator;

function useAnswer(online: boolean) {
  const { email } = useAccount();
  const { data } = useQuery(sharedQuery(email, online));
  return (email && online && data) || undefined;
}

async function change(act: 'add' | 'edit' | 'remove', body: object) {
  const { email } = getAccount(),
    now = await client.shared(act, body);
  queryClient.setQueryData(sharedQuery(email, true).queryKey, now);
}
export const shareRoute = (draft: ShareDraft) => change('add', draft);
export const editShared = (id: string, words: SharedWords) => change('edit', { id, ...words });
export const takeBack = (id: string) => change('remove', { id });
