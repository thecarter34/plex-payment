# Plex Payment Request Notifier

This lightweight Docker application acts as a middleware between Overseerr and your users. When a request is **approved** in Overseerr, this app receives the webhook and emails the requester a JJCTech-branded confirmation with a Venmo deep-link for tipping the server.

## Features
- 🚀 **Automated**: Listens for `MEDIA_APPROVED` / `MEDIA_AUTO_APPROVED` webhooks from Overseerr.
- 📧 **Notifications**: Emails the requester a JJCTech-branded confirmation with a direct Venmo deep-link.
- 🎨 **Polished template**: Dark-themed HTML email (cyan→blue→purple gradient hero + CTA, WCAG AA contrast, responsive).
- 🐳 **Dockerized**: Ready for TrueNAS Scale, Unraid, or standard Docker.
- 🔄 **Auto-Updating**: GitHub Actions workflow to auto-build and push to Docker Hub on every push to `main`.

## Prerequisites

1.  **System**: TrueNAS Scale, Unraid, or any system with Docker.
2.  **Overseerr**: The interface people use to make requests.
3.  **Gmail Account**: For sending emails (App Password required).
4.  **Venmo Account**: To receive payments.

## Quick Start (No Coding Required)

You do **not** need to download or modify the code. You can simply deploy the pre-built Docker image.

### 1. Deploy via Docker Compose (TrueNAS)
Use the `install.template.yaml` file provided in this repo.

1.  **Copy the YAML below:**

    ```yaml
    version: '3.8'

    services:
      plex-payment:
        # Official Docker Image
        image: thecarter34/plex-payment:latest
        pull_policy: always
        restart: unless-stopped
        ports:
          # Host Port : Container Port
          - "10000:3000"
        environment:
          # --- Venmo Configuration ---
          - VENMO_HANDLE=your_venmo_username
          - PORT=3000

          # --- Email Configuration (Gmail) ---
          - SMTP_HOST=smtp.gmail.com
          - SMTP_PORT=587
          - SMTP_USER=your_email@gmail.com
          # App Password (16 chars, no spaces)
          - SMTP_PASS=abcdefghijklmnop
          - EMAIL_FROM=Plex Admin
    ```

2.  Fill in your `VENMO_HANDLE`, `SMTP_USER`, and `SMTP_PASS`.
3.  Paste into TrueNAS "Custom App" or Portainer Stack.
4.  Click Install.

### 2. Configure Overseerr
1.  **Settings** -> **Notifications** -> **Webhooks**.
2.  **Add Webhook**:
    *   **Url**: `http://<YOUR-NAS-IP>:10000/webhook` (Update port to match your mapping)
    *   **Triggers**: `Media Auto-Approved` and/or `Media Approved`

### Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `VENMO_HANDLE` | Your Venmo Username (no @) | `john_doe` |
| `SMTP_HOST` | SMTP Server | `smtp.gmail.com` |
| `SMTP_PORT` | SMTP Port | `587` |
| `SMTP_USER` | Your Email Address | `me@gmail.com` |
| `SMTP_PASS` | App Password (No spaces) | `abcdefghijklmnop` |
| `EMAIL_FROM` | Sender Name | `Plex Admin` |

## Email Template

The notification email is rendered from `templates/email.html` (JJCTech dark theme) and uses the template placeholders that are substituted by `server.js` at request time:

| Placeholder | Replaced with |
|-------------|---------------|
| `{{SUBJECT}}` | The approved media title (e.g. `Runner (2026)`) |
| `{{VENMO_URL}}` | The Venmo pay link with the request title pre-filled in the note |
| `{{VENMO_WEB_URL}}` | Web pay composer (`https://account.venmo.com/payment-link?…`) — renders “Sign in to pay” with the recipient and note pre-filled, never redirects |
| `{{POSTER_BLOCK}}` | Poster image + link for this title, or empty when the payload carries no artwork |
| `{{TMDB_ATTRIBUTION}}` | TMDB attribution notice — present only when a poster is shown |
| `{{CONTACT_BLOCK}}` | Footer contact line: phone, jjctech.net and the sending account's address, built from `SMTP_USER` so it can never drift |
| `{{YEAR}}` | Current year (`new Date().getFullYear()`) — never hardcoded |

## Contact and opt-out

The footer contact line is built from `SMTP_USER` — the account the mail actually comes
from — so the address shown to a recipient can never drift from the sender. There is
**no opt-out mechanism**: the tip ask is a one-off on a private server, and a
"reply to stop asking" flag was explicitly declined.

The resulting email subject is `Now Available: <title>` — the email fires on `MEDIA_AVAILABLE`, not on approval. If the template file is missing or any placeholder is misspelled, the regex escape in `server.js` (`/\{\{SUBJECT\}\}/g` etc.) silently leaves the literal `{{...}}` token in the email — verify the template ships inside the Docker image (the `Dockerfile` must `COPY . .`, not just `COPY server.js package.json`).

### Venmo links — only one of the three forms works from an email

| URL | Opens the app? | Result |
|-----|----------------|--------|
| `https://venmo.com/?txn=pay&recipients=USER&note=NOTE` | no | **HTTP 202, zero-byte body.** Empty JS shell, no pay page. Dead. Shipped 2026-07 → 2026-12-30. |
| `https://venmo.com/USER?txn=pay&note=NOTE` | only via `venmo://` | 302 → `account.venmo.com` → on a **phone** 307 → `venmo://paycharge?…`. Custom schemes are blocked by mail clients and in-app browsers. Shipped briefly on 2026-12-30 as the "fix" — still broken. |
| `https://venmo.com/payment/?recipients=USER&txn=pay&note=NOTE` | opens the app, **but uselessly** | `/payment/` is a claimed path (iOS universal link, Android app link) so the app *does* launch — but it ignores the pay params and lands on the generic Venmo home screen. Verified on device 2026-12-30. |
| `https://venmo.com/u/USER` | **YES, to the profile** | Venmo's own "share my profile" link. `/u/*` is a claimed iOS universal-link path and `venmo.com` is `handle_all_urls` for `com.venmo` on Android, so the OS hands off to the app and it shows the profile with a **Pay** button. **This is the CTA.** |
| `https://account.venmo.com/payment-link?recipients=USER&txn=pay&note=NOTE` | no | HTTP 200 on every user agent. Renders the composer: *"Sign in to pay Josh Carter @ jjcarter34 — Here's the request: <note>"*. Never redirects. Best web fallback. |

The email uses **two buttons**: the gradient CTA is `{{VENMO_URL}}` →
`https://venmo.com/u/<handle>` (opens the app at the profile), and a secondary
outline button ("Pay on the web") is `{{VENMO_WEB_URL}}` → the `payment-link`
composer with the recipient and note pre-filled. Those two buttons are the only
links in the email — no copy-paste fallback block.

The CTA is deliberately the **profile**, not a pre-filled pay sheet: the app
ignores pay params on the `/payment/` route, and a profile link is Venmo's own
documented deep-link convention.

Which one opens the app is decided by Venmo's app-link manifests, not by the URL
shape, so check them when it changes:

```bash
# iOS: which paths does the production app claim?
curl -s https://venmo.com/.well-known/apple-app-site-association | \
  python3 -c "import json,sys; d=json.load(sys.stdin); \
  [print(p) for x in d['applinks']['details'] \
   if x['appID']=='6DEPQ9SPDK.net.kortina.labs.Venmo' for p in x.get('paths',[])]"

# Android: handle_all_urls means ANY path on the domain opens the app
curl -s https://venmo.com/.well-known/assetlinks.json
```

A claimed path only means the OS hands off to the app — it does **not** mean the app
routes that path to anything useful. `/payment/` is claimed and opens the app, but
the app drops the pay params and shows its home screen. Only the device can confirm
which route the app actually honours, so verify the CTA on a real phone before
shipping it.

Always verify with a **phone** user agent too — desktop behaviour hides the problem:

```bash
curl -sS -D - -o /dev/null \
  -A 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' \
  'https://venmo.com/u/USER'
# the URL must stay on venmo.com and NOT redirect to a venmo:// scheme
```

Do not hardcode `venmo://paycharge?…` in the email: `venmo://` is not a mail-safe
scheme, Gmail and several other clients strip or refuse it.

### Escaping

`server.js` HTML-escapes every substituted value before it reaches the template —
a raw `&` between query params is invalid HTML and email sanitizers (Gmail
especially) can mangle the link, and a title containing `<` or `"` would break the
markup. It also uses **replacer functions** rather than plain strings: `String.replace()`
treats `$&`, `$'` and `$$` in the replacement as substitution patterns, so a title
containing `$` would otherwise corrupt the rendered email.

### Editing the template

The template is a single self-contained HTML file with inline styles for email-client compatibility (Apple Mail, Gmail, Outlook Mac, iOS Mail render fully; Outlook Windows degrades gracefully — gradient → flat color, rounded corners → sharp). To iterate, edit `templates/email.html` locally, then:

```bash
# Render a preview in your browser before committing
google-chrome --headless --screenshot=/tmp/email-preview.png \
  --window-size=700,1200 \
  "file://$(pwd)/templates/email.html"
```

Audit checklist before any template change:
- [ ] All seven placeholders preserved (`{{SUBJECT}}`, `{{VENMO_URL}}`, `{{VENMO_WEB_URL}}`, `{{POSTER_BLOCK}}`, `{{TMDB_ATTRIBUTION}}`, `{{CONTACT_BLOCK}}`, `{{YEAR}}`)
- [ ] All text colors clear WCAG AA (≥4.5:1 for body, ≥3:1 for large/bold) against the dark card
- [ ] Hero + CTA gradient identity preserved (`#00d4ff` → `#0066ff` → `#8b5cf6`)
- [ ] No `display: flex`, no CSS Grid — table-based layout only for Outlook compat
- [ ] SVG logo has `role="img"` and `aria-label="JJC Tech"`

## Operations Runbook

This app has **no logic of its own to break** — it works or fails entirely on the
Seerr (Overseerr fork) `webhook` notification agent. Everything below is that one
dependency.

### Required Seerr webhook agent settings

`Settings → Notifications → Webhook` in Seerr, persisted at
`/mnt/solid/apps/seerr/config/settings.json` → `notifications.agents.webhook`:

| Field | Required value | Why |
|-------|----------------|-----|
| `enabled` | `true` | Disabled agent = silent no-op, no error anywhere |
| `options.webhookUrl` | `http://192.168.1.253:10000/webhook` | TrueNAS LAN IP → host port 10000 → container 3000 |
| `types` | `8` | `8` = MEDIA_AVAILABLE — fires when the media is downloaded and ready to stream |
| `options.jsonPayload` | the `{{...}}` template (keep it) | Carries `{{requestedBy_email}}` — without it `server.js` has no address to email |

### The `types` mask is not what it looks like

Seerr's `WebhookAgent.send()` calls `hasNotificationType(type, settings.types)`,
but that helper's signature is `hasNotificationType(types, value)`. The arguments
are effectively **swapped**, so the real test is:

```
(settings.types | 32) & notificationType   → must be non-zero
```

With `types = 8` the effective mask is `40`, which matches **only** `MEDIA_AVAILABLE (8)`
and `TEST_NOTIFICATION (32)` — exactly the two types `server.js` handles. The tip ask
fires when the media is downloaded and ready to stream, not when the request is
approved, so nobody gets asked to pay for something they cannot watch yet.
`MEDIA_PENDING`, `MEDIA_DECLINED`, `MEDIA_APPROVED`, `MEDIA_AUTO_APPROVED` and
`MEDIA_FAILED` are deliberately excluded.

**Do not "fix" the mask by guessing the enum.** `types = 2` looks like
`MEDIA_PENDING` but, after the swap, `(2 | 32) & 128 = 0` — it silently delivers
**nothing at all** for every approval. That is exactly what happened (see below).

To go back to firing on approval instead, set `types = 132` (MEDIA_APPROVED |
MEDIA_AUTO_APPROVED) **and** change the `notificationType` gate in `server.js` — the
email copy is written for one trigger or the other, not both.

### Deploy a new image to TrueNAS

The GitHub Action builds and pushes `thecarter34/plex-payment:latest` on every push
to `main` (multi-arch amd64 + arm64). **Pushing the image does nothing on its own** —
`pull_policy: always` only re-checks Docker Hub on the next container create, it does
not restart a running container.

```bash
# 1. tag the current image first — this is the rollback
ssh truenas "sudo docker tag thecarter34/plex-payment:latest \
             thecarter34/plex-payment:rollback-YYYYMMDD"

# 2. pull the new image and roll the custom app
ssh truenas "sudo docker pull thecarter34/plex-payment:latest && \
             sudo midclt call app.redeploy plex-payment"

# 3. confirm the new code is actually running
ssh truenas "sudo docker exec ix-plex-payment-plex-payment-1 sh -c \
             'grep -n \"venmo.com/\" /app/server.js'"

# 4. roll back
ssh truenas "sudo docker tag thecarter34/plex-payment:rollback-YYYYMMDD \
             thecarter34/plex-payment:latest && \
             sudo midclt call app.redeploy plex-payment"
```

Rollback is the **image tag**, not a git revert — the container only ever runs what
is in the image.

### Verify it end to end

```bash
# 1. Seerr can reach the app
ssh truenas "sudo docker exec ix-seerr-seerr-1 sh -c \
  'wget -q -O- --timeout=5 http://192.168.1.253:10000/'"
#    → "Plex Payment Service Running"

# 2. The agent is enabled and pointing at the app (Seerr REST API, Bearer = base64 apiKey from settings.json)
curl -s -H "X-API-Key: <apiKey from settings.json>" \
  http://127.0.0.1:30042/api/v1/settings/notifications/webhook
#    → enabled: true, types: 132, webhookUrl: http://192.168.1.253:10000/webhook

# 3. Fire a test notification through the real agent (no email side effect)
curl -X POST -H "X-API-Key: <key>" -H "Content-Type: application/json" \
  --data-binary @<same body> \
  http://127.0.0.1:30042/api/v1/settings/notifications/webhook/test
#    → HTTP 204, and plex-payment logs "Received webhook: … TEST_NOTIFICATION"

# 4. The app sent real mail (last 10 lines)
ssh truenas "sudo docker logs --tail 10 ix-plex-payment-plex-payment-1"
#    → "Email sent to <requester>"
```

### Incident — 2026-12-30: silent no-op for 26 days

**Symptom:** no approval emails since **2026-12-04**; the app container was healthy
and Seerr kept firing `MEDIA_AUTO_APPROVED` the whole time.

**Root cause (two parts, both in the Seerr agent config — the app was innocent):**
1. `types` had been changed to `2`. After the swapped-argument bug described above
   that mask matches no approval type, so the agent delivered nothing.
2. On 2026-12-30 18:35 the agent was also **disabled**, and its `webhookUrl` was
   **overwritten with the Discord agent's URL** (verified: byte-identical to
   `notifications.agents.discord.options.webhookUrl`). The Discord agent itself was
   untouched and still working.

**Fix applied:** through Seerr's own REST API (`POST /api/v1/settings/notifications/webhook`),
never by hand-editing `settings.json`:

```json
{ "enabled": true, "embedPoster": true, "types": 132,
  "options": { "jsonPayload": "<the {{...}} template, unmodified>",
               "webhookUrl": "http://192.168.1.253:10000/webhook",
               "authHeader": "", "customHeaders": [], "supportVariables": false } }
```

Backup of the pre-fix settings file:
`/mnt/solid/apps/seerr/config/settings.json.bak-webhookfix-20261231-004206`

**Verified:** end to end with a real request (request #136, `Jumanji: Open World
(2026)`): Seerr logged `Sending webhook notification {type: MEDIA_AUTO_APPROVED}`,
plex-payment logged `notification_type: MEDIA_AUTO_APPROVED` → `Email sent to
littlecarter21@gmail.com`.

**Trigger changed 2026-12-30:** the email now fires on `MEDIA_AVAILABLE` (media
downloaded, ready to stream) instead of on approval — `types = 8`, and `server.js`
only acts on `MEDIA_AVAILABLE` and `TEST_NOTIFICATION`. The subject line became
`Now Available: <title>` and the template copy was rewritten to match.

**Lesson:** a notification agent that is disabled or mis-pointed produces **no error
anywhere** — Seerr logs a cheerful "Sending notification(s) for MEDIA_AUTO_APPROVED"
whether or not an agent actually delivered it. Always verify delivery by reading the
**receiver's** log, not the sender's.

### Incident — 2026-12-30: dead "Pay with Venmo" button

**Symptom:** the email arrived, the Venmo button did nothing. The app, the SMTP
credentials, the template, and the Venmo account were all fine.

**Root cause:** `server.js` built the link as
`https://venmo.com/?txn=pay&recipients=<handle>&note=…`. That form still answers,
but with **HTTP 202 and a zero-byte body** — an empty JS shell that never renders the
pay composer, so the button looks inert. Venmo now expects the username in the
**path**: `https://venmo.com/<handle>?txn=pay&note=…`, which its own server translates
into `https://account.venmo.com/payment-link?…` (HTTP 200) and which hands off to the
`venmo://` app scheme on mobile.

**Fix (two rounds).** Round one replaced the bare-domain form with
`https://venmo.com/<user>?txn=pay` — which returned 200 on desktop and *still did
nothing on a phone*, because Venmo redirects it to `venmo://paycharge?…` and mail
clients block custom schemes. Round two links straight at
`https://account.venmo.com/payment-link?recipients=<user>&txn=pay&note=…`, which
serves the web composer on every user agent.

Also added HTML-escaping of every substituted value, replacer functions instead of
string replacements (a title containing `$` would otherwise be mangled by
`String.replace`'s `$`-pattern rules), and `{{VENMO_PROFILE_URL}}` as a fallback link
that does not depend on the pay endpoint at all.

**Verified:** rendered href is
`https://account.venmo.com/payment-link?recipients=jjcarter34&amp;txn=pay&amp;note=…`
(HTML-escaped); the live URL returns **200** on a phone user agent with **no**
`venmo://` redirect, and the page renders *"Sign in to pay Josh Carter @ jjcarter34 —
Here's the request: <note>"*. Titles containing `&`, `<`, `>`, `"` and `$` all render
without breaking the markup.

**Lesson:** when a "fix" returns 200 on desktop, test the *phone* user agent before
calling it done — the redirect behaviour differs, and the phone is where email links
actually get tapped.
