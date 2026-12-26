// Sending the sign-in code. A port, so that a mail service is one more implementation (docs/PLAN-accounts.md).
export interface MailSender {
  sendCode(to: string, code: string): Promise<void>;
  /** To a moderator: that there are new reports on shared routes. */
  sendReported(to: string, count: number): Promise<void>;
}

/** `ACCOUNTS_MAIL`: which sender. `ACCOUNTS_MAIL_FROM`: the address the mail comes from. `EMAIL`: Cloudflare's binding. */
export type MailEnv = { ACCOUNTS_MAIL?: string; ACCOUNTS_MAIL_FROM?: string; EMAIL?: SendEmail };

/**
 * Prints the code instead of sending it: for development, and a stack for one person. Chosen with ACCOUNTS_MAIL=log.
 * Not through log.ts, which takes codes and addresses out.
 */
export const logMail: MailSender = {
  async sendCode(to, code) {
    console.log(`Sign-in code for ${to}: ${code}`);
  },
  async sendReported(to, count) {
    console.log(`Mail to ${to}: ${reportedMail(count).subject}`);
  },
};

/** Cloudflare Email Service, from an address on a domain set up there. A failure throws, so the app can say so. */
export const cloudflareMail = (email: Pick<SendEmail, 'send'>, from: string): MailSender => ({
  async sendCode(to, code) {
    await email.send({ to, from: { email: from, name: 'Whitelark' }, ...codeMail(code) });
  },
  async sendReported(to, count) {
    await email.send({ to, from: { email: from, name: 'Whitelark' }, ...reportedMail(count) });
  },
});

/** The mail, in words. Text only: nothing to load, no links to be fooled by. */
export const codeMail = (code: string) => ({
  subject: `${code} is your Whitelark code`,
  text: `${code}

Type this code in Whitelark to sign in. It works once, for five minutes.

If you didn't ask for it, someone may have typed your address by mistake. You can ignore this mail: without the code
nobody gets in. Never give the code to anyone.
`,
});

/** No names and nothing of what was written: that stays in the app. */
export const reportedMail = (count: number) => ({
  subject: `${count} new ${count === 1 ? 'report' : 'reports'} on shared routes`,
  text: `The list is in Whitelark, under Settings → Account → Reported routes.

You get this mail once a day at most, as you look after the shared routes.
`,
});

/** The sender the settings name; none when they don't, so a missing setting never prints codes. */
export function mailSender(env: MailEnv): MailSender | undefined {
  if (env.ACCOUNTS_MAIL === 'log') return logMail;
  if (env.ACCOUNTS_MAIL === 'cloudflare' && env.EMAIL && env.ACCOUNTS_MAIL_FROM)
    return cloudflareMail(env.EMAIL, env.ACCOUNTS_MAIL_FROM);
  return undefined;
}
