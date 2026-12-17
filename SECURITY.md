# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately using GitHub's **Report a vulnerability** button on the repository's Security tab (private vulnerability reporting), rather than in a public issue. Include steps to reproduce and the impact you see. We aim to reply within a week.

## Scope

In scope: link signing and verification, session and nonce handling, the admin API, rate limiting, request screening, and anything that lets a viewer get content they should not.

Out of scope: the browser-side deterrents in `public/guard.js` being bypassed by turning off JavaScript, using a proxy, or photographing the screen. These are documented limits, not vulnerabilities.

## Deploying safely

- Use long random values for `LINK_SECRET` and `ADMIN_TOKEN` and set them as Cloudflare secrets, never in `wrangler.toml`.
- Put `/admin*` behind Cloudflare Access (Zero Trust) as well as the admin token.
- Rotating `LINK_SECRET` invalidates every link already sent.
