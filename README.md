# VibeSafe

**Share HTML pitch decks and reports through private, per-viewer links that are hard to copy, scrape or forward. Runs entirely on Cloudflare Workers.**

You send each investor, client or teammate their own signed link. The page they open contains no deck content. After the browser solves a small proof-of-work puzzle, slides arrive one image at a time, are drawn on a canvas with the viewer's email as a watermark, and only the current slide is kept in memory. Open DevTools or point a script at it and the page wipes itself to blank white, and the link stays blank until you reset it.

![Sample report with viewer watermark](docs/screenshots/report-overview.png)

> The screenshots and the bundled sample report use a fictional company and dummy data.

## Features

- **Per-viewer signed links.** HMAC-signed with expiry, open limits and one-click revoke. Each link is bound to the first device that opens it, so a forwarded link does not work.
- **Team links.** One link for a whole team, any device. Per-device limits on opens, PDF downloads and restores, a cap on the number of devices, and blocking that affects only the device that misbehaved.
- **Open team access.** An opt-in mode for trusted internal teammates: copy, print and save allowed, no watermark, DevTools allowed but logged.
- **Visible watermark.** Viewer email and session ID tiled over every slide, report page and summary PDF, so a leaked screenshot points back to its source.
- **Copy and print blocking.** Text selection, copy, right-click, drag, save, print and view-source shortcuts are blocked. The page blurs when the tab loses focus.
- **DevTools wipe and restore.** Three independent DevTools signals (window size gap, debugger timing, console probe). On a hit, the document is replaced with an empty page and the server marks the link. The real viewer gets a limited number of self-service restores; automation never does.
- **Bot blocking.** Request screening on user agent, Accept headers, Sec-Fetch and client hints, a hidden honeypot link, proof of work, a rotating nonce per slide, a minimum interval between slides and rate limits per IP, link and session (Durable Object).
- **Interactive reports.** Besides image decks, ship a JSON report rendered as a tabbed page with filters, search, sortable tables and a fix-plan checklist. A sample audit is bundled so the demo works out of the box.
- **PDF summary and detailed PDF.** A two-page executive brief, generated per viewer with their watermark, and a full multi-page detailed report for open team access links only. Both are built by a small dependency-free PDF writer in the Worker.
- **Admin page.** Create links, see opens and devices, revoke, reset, unbind and read the activity log.
- **No runtime dependencies.** The Worker uses Web APIs and Cloudflare bindings only.

| Interactive report | Summary PDF | Detailed PDF |
| --- | --- | --- |
| ![Findings tab](docs/screenshots/report-findings.png) | ![Summary PDF](docs/screenshots/pdf-summary.png) | ![Detailed PDF](docs/screenshots/pdf-detailed.png) |

## Honest limits

No web page can stop a determined person from keeping what they can see. VibeSafe makes copying slow, awkward and traceable; it does not make it impossible.

- **Screenshots and phone cameras cannot be stopped.** The watermark is what makes a leaked image traceable.
- **Browser-side measures can be bypassed** by turning off JavaScript, using a proxy, or patching the page. They stop casual copying, not experts. The server-side layers (signed links, device binding, proof of work, nonces, rate limits) are what you rely on.
- **DevTools detection uses heuristics.** It can miss some setups and, rarely, trip on unusual window layouts. That is why the viewer gets a limited self-service restore.
- **Image slides are not accessible to screen readers** and their text cannot be searched. Use an interactive report if that matters.
- **Open team access** links hand out a clean copy by design. Use them only for people you trust.

## How it works

```mermaid
flowchart LR
  V["Viewer's browser"] -- "signed link" --> W["Cloudflare Worker"]
  W -- "empty shell + challenge" --> V
  V -- "proof of work" --> W
  V -- "one slide per request + nonce" --> W
  W <--> D1[("D1: links, sessions, events")]
  W <--> R2[("R2: slide images")]
  W <--> DO[["Durable Object: rate limits"]]
  A["You: admin page"] -- "Bearer token" --> W
```

More detail, including the request flow and data model, is in [docs/architecture.md](docs/architecture.md).

| Layer | Where | Stops |
| --- | --- | --- |
| HMAC-signed links with expiry, open limit, revoke | `src/crypto.js`, `src/index.js` | Guessing, forwarding after expiry |
| Device binding (cookie) | `src/index.js` | Forwarding a link to someone else |
| Proof of work before any content | `src/crypto.js`, `public/viewer.js` | Bulk scraping |
| One slide per request, rotating nonce, minimum interval | `src/index.js` | Replays, scripted downloads |
| Request screening (headers, user agent, Sec-Fetch, client hints), honeypot link | `src/bot.js` | Scripts and headless browsers |
| Rate limits per IP, link and session (Durable Object) | `src/limiter.js` | Floods |
| Slides as images, canvas rendering, watermark | `scripts/build-deck.mjs`, `public/viewer.js` | Copying text; makes leaks traceable |
| Copy, print and shortcut blocks; DevTools detection | `public/guard.js` | Casual copying and inspection |

## Quick start (local, no Cloudflare account needed)

Requires Node.js 20 or later.

```sh
git clone https://github.com/WakhraDJ/Vibe-Code-Safe-Pitching-Solution-Piracy-Safe-Document-Sharing/
cd vibesafe
npm ci
cp .dev.vars.example .dev.vars
npm run dev
```

Then open `http://localhost:8787/admin/`, enter the admin token from `.dev.vars` (`change-me-too` in the example) and create a link for the deck `sample-audit`. Open the link in a normal browser window.

Or from the command line:

```sh
curl -s -H 'authorization: Bearer change-me-too' -H 'content-type: application/json' \
  -d '{"deckId":"sample-audit","viewer":"jane@example.com"}' \
  http://localhost:8787/admin/api/links
```

Try opening DevTools on the page: it goes blank, and reloading the link shows a white page with a restore button.

## Deploy to Cloudflare

1. **Install and log in:** `npx wrangler login`.
2. **Set the two secrets** (use long random strings, for example from `openssl rand -base64 32`):
   ```sh
   npx wrangler secret put LINK_SECRET
   npx wrangler secret put ADMIN_TOKEN
   ```
3. **Deploy:** `npm run deploy`. The first deploy creates the D1 database `vibesafe` and the R2 bucket `vibesafe-decks` if they do not exist. The Worker creates its tables itself on first use, so no migration step is needed (`npm run db:migrate` is there if you prefer to run it).
4. **Optional, custom domain:** uncomment `routes` in `wrangler.toml` and set your own hostname. The zone must be on the same Cloudflare account.
5. **Recommended:** protect `/admin*` with Cloudflare Access (Zero Trust) as well as the admin token.

You can also connect the repo to **Cloudflare Workers Builds** (build command empty, deploy command `npm run deploy`) and set the secrets under Settings → Variables and Secrets. GitHub Actions in this repo only runs the tests.

### Configuration

| Name | Kind | Default | Meaning |
| --- | --- | --- | --- |
| `LINK_SECRET` | secret | none | Signs links. Rotating it invalidates every link already sent. |
| `ADMIN_TOKEN` | secret | none | Bearer token for the admin API and admin page. |
| `POW_DIFFICULTY` | var | `16` | Leading zero bits for proof of work. 16 is about 1 s on a laptop, 2 to 3 s on a phone. |
| `SLIDE_MIN_INTERVAL_MS` | var | `250` | Faster than this between slides looks scripted and trips the session. |

## Add your own deck

Any HTML page works. Each `<section>` or `.slide` becomes one slide; a long page with no sections is cut into 16:9 screens.

```sh
npx playwright install chromium
node scripts/build-deck.mjs examples/sample-deck/index.html sample-deck "Sample deck"           # build only, into out/
node scripts/build-deck.mjs examples/sample-deck/index.html sample-deck "Sample deck" --upload  # build and upload to R2
```

The deck then appears in the admin page. `examples/sample-deck/` is a five-slide fictional deck you can use to try it. Keep your real decks out of the repo (`decks/` is git-ignored).

## Add your own interactive report

Reports are JSON files in `src/pages/`, registered in `PAGES` (and optionally `PDFS`) in `src/index.js`, and rendered by `public/report.js`. They live in the Worker bundle, never in public assets, and are served at `/<slug>?k=<signed link>`. The bare URL only shows a "private page" notice.

Use `src/pages/sample-audit.json` and `src/pages/sample-audit.pdf.json` as templates. Every tab is optional: leave out a key (for example `payments` or `devices`) and the detailed PDF skips that section.

## Open team access

For **trusted internal team members only**. In the admin page, tick **Team link** and **Open team access**. On such a link:

- Viewers can select, copy, print and save; the copy, print and shortcut blocks are off.
- There is no watermark on the page, slides or summary PDF.
- DevTools, automation and the honeypot no longer blank the page; they are logged as `note` events (`open:<reason>`).
- Request screening of user agents is skipped, the report JSON may be fetched again (20 times a minute per session) and slides have no minimum interval.
- Report pages offer a **Download detailed PDF** button. Ordinary links never get it.

The signed link, expiry, revoke, logging, rate limits, per-device limits and the device cap still apply. Anyone with an open-access link can keep and pass on a clean copy, so do not use it for clients or investors.

## Develop

```sh
npm run dev     # local Worker with local D1, R2 and Durable Objects
npm test        # node --test, no extra dependencies
npm run build   # syntax check only; Wrangler bundles on deploy
```

```
src/
  index.js      routes: viewer, content API, PDF, unlock, honeypot, admin API
  crypto.js     link signing, proof of work
  bot.js        request screening
  limiter.js    rate limiter (Durable Object)
  pdf.js        dependency-free PDF writer: summary and detailed reports
  html.js       HTML shells and security headers
  pages/        interactive report JSON (bundled sample: fictional data)
public/         viewer, report renderer, guard, admin UI (no content)
scripts/        build-deck.mjs: HTML deck to slide images, upload to R2
migrations/     D1 schema (also applied automatically on first use)
examples/       sample deck (fictional)
test/           node:test suites
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to get involved and [SECURITY.md](SECURITY.md) to report a vulnerability.

## Roadmap

Ideas, not promises. Contributions welcome.

- [ ] Upload decks from the admin page instead of the command line
- [ ] Per-slide view analytics (time on slide) in the admin page
- [ ] Email delivery of links with optional one-time code
- [ ] Invisible (steganographic) watermark alongside the visible one
- [ ] PDF decks as input, not only HTML
- [ ] Bulk link creation from a CSV of viewers
- [ ] Webhook when a link is opened or tripped

## License

[MIT](LICENSE)
