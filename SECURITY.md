# Security

## Reporting a problem

Please don't report security problems in public issues. Use GitHub's private reporting instead: on the repository's
**Security** tab, choose **Report a vulnerability**. Only the maintainers can see the report.

Tell us what you found, how to reproduce it, and what it could lead to. We'll answer as soon as we can, and credit you
when it's fixed, if you want.

## What counts

- Anything that could leak a secret: our servers' keys for upstream sources (they must never reach the app or git).
- Ways to make our servers fetch, store or serve something they shouldn't.
- Problems in the app that could harm a user's device or data.

Wrong or missing data from an upstream source is not a security problem: open a normal issue.

## Supported versions

Only the latest version on `main` and the hosted version at whitelark.app get fixes.
