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

The notification email is rendered from `templates/email.html` (JJCTech dark theme) and uses three template placeholders that are substituted by `server.js` at request time:

| Placeholder | Replaced with |
|-------------|---------------|
| `{{SUBJECT}}` | The approved media title (e.g. `Runner (2026)`) |
| `{{VENMO_URL}}` | The Venmo deep-link with the request title pre-filled in the note |
| `{{YEAR}}` | Current year (`new Date().getFullYear()`) — never hardcoded |

The resulting email subject is `Request Approved: <title>`. If the template file is missing or any placeholder is misspelled, the regex escape in `server.js` (`/\{\{SUBJECT\}\}/g` etc.) silently leaves the literal `{{...}}` token in the email — verify the template ships inside the Docker image (the `Dockerfile` must `COPY . .`, not just `COPY server.js package.json`).

### Editing the template

The template is a single self-contained HTML file with inline styles for email-client compatibility (Apple Mail, Gmail, Outlook Mac, iOS Mail render fully; Outlook Windows degrades gracefully — gradient → flat color, rounded corners → sharp). To iterate, edit `templates/email.html` locally, then:

```bash
# Render a preview in your browser before committing
google-chrome --headless --screenshot=/tmp/email-preview.png \
  --window-size=700,1200 \
  "file://$(pwd)/templates/email.html"
```

Audit checklist before any template change:
- [ ] All three placeholders preserved (`{{SUBJECT}}`, `{{VENMO_URL}}`, `{{YEAR}}`)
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
| `types` | `132` | `4` = MEDIA_APPROVED, `128` = MEDIA_AUTO_APPROVED |
| `options.jsonPayload` | the `{{...}}` template (keep it) | Carries `{{requestedBy_email}}` — without it `server.js` has no address to email |

### The `types` mask is not what it looks like

Seerr's `WebhookAgent.send()` calls `hasNotificationType(type, settings.types)`,
but that helper's signature is `hasNotificationType(types, value)`. The arguments
are effectively **swapped**, so the real test is:

```
(settings.types | 32) & notificationType   → must be non-zero
```

With `types = 132` the effective mask is `164`, which matches **only**
`MEDIA_APPROVED (4)`, `MEDIA_AUTO_APPROVED (128)`, and `TEST_NOTIFICATION (32)` —
exactly the three types `server.js` handles. `MEDIA_PENDING`, `MEDIA_DECLINED`,
`MEDIA_AVAILABLE`, and `MEDIA_FAILED` are deliberately excluded so users are never
emailed about requests that are not approved.

**Do not "fix" the mask by guessing the enum.** `types = 2` looks like
`MEDIA_PENDING` but, after the swap, `(2 | 32) & 128 = 0` — it silently delivers
**nothing at all** for every approval. That is exactly what happened (see below).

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

**Verified:** as sole primary and as the fallback rung — and finally end to end with a
real request (request #136, `Jumanji: Open World (2026)`): Seerr logged
`Sending webhook notification {type: MEDIA_AUTO_APPROVED}`, plex-payment logged
`notification_type: MEDIA_AUTO_APPROVED` → `Email sent to littlecarter21@gmail.com`.

**Lesson:** a notification agent that is disabled or mis-pointed produces **no error
anywhere** — Seerr logs a cheerful "Sending notification(s) for MEDIA_AUTO_APPROVED"
whether or not an agent actually delivered it. Always verify delivery by reading the
**receiver's** log, not the sender's.



