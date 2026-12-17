# Contributing to VibeSafe

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

## Getting started

```sh
git clone <your fork>
cd vibesafe
npm ci
cp .dev.vars.example .dev.vars   # local secrets, never committed
npm run dev                      # http://localhost:8787
npm test
```

`npm run dev` runs the Worker locally with local D1, R2 and Durable Objects, so you do not need a Cloudflare account to work on it. See the README for creating a test link against the bundled sample.

## Ground rules

- **Keep it dependency-free at runtime.** The Worker uses only Web APIs and Cloudflare bindings. Dev tools (Wrangler, Playwright) are fine.
- **Never commit real content.** Decks, reports, viewer emails, IDs and secrets stay out of the repo. Samples must be clearly fictional.
- **Server-side first.** Browser-side deterrents are easy to bypass. A change that moves a check from the server to the browser will not be merged.
- **Be honest in docs.** Don't claim protection the code doesn't give (for example, screenshots and phone cameras cannot be stopped).
- **Add a test** for anything in `src/` that can be tested in Node (`node --test`).

## Pull requests

1. Open an issue first for larger changes, so we can agree on the approach.
2. Keep each pull request focused on one change.
3. Run `npm test` before pushing. CI runs the same command.
4. Describe what changed and how you checked it.

## Reporting security issues

Please don't open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).
