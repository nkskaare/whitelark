// Asking the server for something, one thing at a time, and what to say when it doesn't work.
import { useState } from 'react';
import { AccountError } from './client';

/** What went wrong, and what to do about it. */
export function words(e: unknown): string {
  const { problem, minutes } = e instanceof AccountError ? e : new AccountError('failed');
  switch (problem) {
    case 'address':
      return 'That doesn’t look like an e-mail address.';
    case 'mail':
      return 'We couldn’t send the code. Try again in a while.';
    case 'code':
      return 'That code is wrong or too old. Check the newest mail, or ask for a new code.';
    case 'spent':
      return 'Too many wrong tries. Ask for a new code.';
    case 'busy':
      return `Too many tries. Wait ${minutes === 1 ? 'a minute' : minutes > 90 ? `${Math.ceil(minutes / 60)} hours` : `${minutes} minutes`}, then try again.`;
    case 'out':
      return 'You are no longer signed in here. Sign in again first.';
    case 'tag':
      return 'That can’t be a tag. Try another one.';
    case 'taken':
      return 'Someone else has that tag. Try another one.';
    case 'picture':
      return 'That picture can’t be used. Try another one, such as a JPEG or PNG.';
    case 'needed':
      return 'Your shared routes need a tag.';
    case 'route':
      return 'This route can’t be shared.';
    case 'full':
      return 'You have no room for more shared routes.';
    case 'words':
      return 'Web addresses and some words can’t be used here. Change the text and try again.';
    case 'stopped':
      return 'You can’t share more routes for now.';
    case 'gone':
      return 'This route is no longer shared.';
    case 'unsent':
      return 'Some routes or views here are not in your account yet, so they were not removed. Keep them here, or try again.';
    case 'offline':
      return 'No answer. Check your connection and try again.';
    default:
      return 'Something went wrong. Try again in a while.';
  }
}

/** Runs one thing at a time, and keeps what went wrong. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
      return true;
    } catch (e) {
      setError(words(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}
