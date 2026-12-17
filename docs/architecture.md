# Architecture

VibeSafe is one Cloudflare Worker plus four Cloudflare services. There is no other server.

```mermaid
flowchart LR
  subgraph Browser["Viewer's browser"]
    G["guard.js<br/>copy blocks, DevTools detection, wipe"]
    V["viewer.js / report.js<br/>proof of work, canvas, watermark"]
  end

  subgraph Worker["Cloudflare Worker (src/index.js)"]
    L["Link check<br/>HMAC signature, expiry, revoke,<br/>device binding, team limits"]
    B["Request screening<br/>src/bot.js"]
    P["Proof of work + session nonce<br/>src/crypto.js"]
    S["Content API<br/>/api/slide, /api/page, /api/pdf"]
    A["Admin API<br/>/admin/api/*"]
  end

  D1[("D1<br/>links, sessions,<br/>events, devices")]
  R2[("R2<br/>slide images<br/>+ manifest")]
  DO[["Durable Object<br/>RateLimiter"]]
  AS["Static assets<br/>public/ (no content)"]
  Admin["You<br/>admin page"]

  V -- "GET /v/&lt;token&gt; or /&lt;page&gt;?k=" --> L
  L --> B --> P
  V -- "POST /api/pow" --> P
  V -- "POST /api/slide (one at a time)" --> S
  G -- "sendBeacon /api/trip" --> L
  S --> R2
  L --> D1
  S --> D1
  L --> DO
  S --> DO
  Admin -- "Bearer ADMIN_TOKEN" --> A --> D1
  Worker --> AS
```

## Request flow for a viewer

1. **Open the link.** The Worker verifies the HMAC signature and expiry before touching the database, then checks revoke status, view limit, device binding (personal links) or per-device allowances (team links), and screens the request headers.
2. **Empty shell.** The response is an HTML shell with no deck content, a session ID and a proof-of-work challenge. Cookies bind the session and device.
3. **Proof of work.** The browser finds a nonce whose SHA-256 has the required leading zero bits (about a second on a laptop) and posts it to `/api/pow`. The Worker returns the deck manifest, the watermark text and a first nonce.
4. **Content, one piece at a time.** For decks, each `/api/slide` call must carry the nonce from the previous response and respect a minimum interval; the image is drawn on a canvas under a watermark and only the current slide is kept in memory. For interactive pages, the JSON is sent once per session; a second request trips the session.
5. **Trip.** DevTools, automation, the honeypot link, replays or scripted speed mark the link (or, on team links, only that device) as tripped. Every reload then gets a blank white page. The admin can reset it, and a DevTools-style trip allows a limited self-service restore.

## Data

| Store | Holds |
| --- | --- |
| D1 `links` | One row per link: deck, viewer label, expiry, max views, bound device, revoked, tripped |
| D1 `sessions` | One row per open: challenge, current nonce, last slide time, IP, user agent |
| D1 `events` | Audit log: open, slide, page, pdf, trip, bot, blocked, revoke, reset |
| D1 `team_links`, `clients`, `open_links` | Team link settings, per-browser allowances, open-access flag |
| R2 `decks/<id>/` | `manifest.json` and slide images built by `scripts/build-deck.mjs` |
| Durable Object `RateLimiter` | Sliding-window counters per IP, link and session |
| Worker bundle `src/pages/` | Interactive report JSON and PDF summary data |
