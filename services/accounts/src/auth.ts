// Better Auth, set up to keep as little as it can: an e-mail address, and sessions with no IP address and no browser name.
import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins/bearer';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { keyedHash } from './limits';
import type { MailSender } from './mail';

export type AuthSettings = { db: D1Database; secret: string; origins: string[]; mail: MailSender };

export const BASE = '/api/account';

/** `origin`: the app's web address (https there: the cookie is sent over https only), not the one this Worker is asked at. */
export const makeAuth = ({ db, secret, origins, mail }: AuthSettings, origin: string) =>
  betterAuth({
    appName: 'Whitelark',
    baseURL: origin,
    basePath: BASE,
    secret,
    database: db,
    trustedOrigins: origins,
    telemetry: { enabled: false },
    // Our own limits (limits.ts) count per sender and per address; the library's keep the IP address as it is.
    rateLimit: { enabled: false },
    advanced: {
      ipAddress: { disableIpTracking: true },
      // Sent here only: not along with searches, maps and weather, which have no business knowing who is signed in.
      defaultCookieAttributes: { path: BASE },
    },
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    user: { deleteUser: { enabled: true } },
    databaseHooks: {
      // A caller may send a name and a picture along when signing in: neither is kept.
      user: { create: { before: async (user) => ({ data: { ...user, name: '', image: null } }) } },
      session: { create: { before: async (s) => ({ data: { ...s, ipAddress: null, userAgent: null } }) } },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        // Not 'hashed': that is a plain SHA-256, and all million codes can be tried in a second.
        storeOTP: { hash: (code) => keyedHash(secret, `code:${code}`) },
        sendVerificationOTP: ({ email, otp }) => mail.sendCode(email, otp),
      }),
      // Signed tokens only: without this the token as it stands in the database is enough to be let in.
      bearer({ requireSignature: true }),
    ],
  });
