// The answers when something can't be done.
export const error = (status: number, message: string, code?: string) =>
  Response.json({ error: message, code }, { status, headers: { 'Cache-Control': 'no-store' } });

export const tooMany = (wait: number) => {
  const res = error(429, 'too many tries');
  res.headers.set('Retry-After', String(wait));
  return res;
};
