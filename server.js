const express = require('express');
const bodyParser = require('body-parser');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(bodyParser.json());

// Venmo configuration
const VENMO_HANDLE = process.env.VENMO_HANDLE; // e.g., 'Your-Name-123'
// Email configuration
const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = process.env.SMTP_PORT || 587;
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;
const EMAIL_FROM = process.env.EMAIL_FROM;

// Load HTML email template once at startup
const EMAIL_TEMPLATE = fs.readFileSync(path.join(__dirname, 'templates', 'email.html'), 'utf8');

if (!VENMO_HANDLE) {
    console.warn('WARNING: VENMO_HANDLE is not set. Links will likely fail.');
}

// Transporter for Nodemailer
const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: false, // true for 465, false for other ports
    auth: {
        user: SMTP_USER,
        pass: SMTP_PASS,
    },
});

app.post('/webhook', async (req, res) => {
    console.log('Received webhook:', JSON.stringify(req.body, null, 2));

    const payload = req.body;

    // Overseerr payload structure (based on standard notifications)
    // We look for 'notification_type'

    const notificationType = payload.notification_type;

    // Only act on availability + test pings.
    //
    // We fire on MEDIA_AVAILABLE (the media is downloaded and ready to stream) rather than
    // MEDIA_APPROVED / MEDIA_AUTO_APPROVED, so the tip ask lands when the requester can
    // actually watch it. MEDIA_PENDING / MEDIA_DECLINED stay excluded so nobody is asked
    // to pay for something that never arrived.
    if (notificationType === 'MEDIA_AVAILABLE' || notificationType === 'TEST_NOTIFICATION') {
        const subject = payload.subject || 'Unknown Title';
        const message = payload.message || '';

        // Overseerr sends user info in internal objects often, but payload varies.
        // Assuming we can get email from 'request' object or 'user' object if provided.
        // Standard Overseerr webhook might just have 'email' if configured in the payload options json?
        // Actually, Overseerr webhooks are often generic. We might need to dig into 'request' -> 'requestedBy' -> 'email'.

        let userEmail = null;
        if (payload.email) {
            userEmail = payload.email;
        } else if (payload.request) {
            if (payload.request.requestedBy_email) {
                userEmail = payload.request.requestedBy_email;
            } else if (payload.request.requestedBy && payload.request.requestedBy.email) {
                userEmail = payload.request.requestedBy.email;
            }
        }

        // Test notifications: if a real email is included, fire a real test email
        // end-to-end. If no email is in the payload (the default for Overseerr's
        // "Test" button), just ack so we don't 500.
        if (notificationType === 'TEST_NOTIFICATION' && !userEmail) {
            console.log('Test notification received (no email in payload — ack only).');
            return res.status(200).send('Test received');
        }

        if (userEmail) {
            console.log(`Processing request for: ${subject} from ${userEmail}`);

            // Generate Venmo Link
            //
            // Venmo retired the bare-domain form `https://venmo.com/?txn=pay&recipients=USER`.
            // It still answers, but with HTTP 202 and a zero-byte body — an empty JS shell
            // that never renders the pay composer, so the button looks dead (2026-12-30).
            //
            // The username belongs in the PATH. Venmo's own server translates
            // `https://venmo.com/USER?txn=pay&note=...` into the live payment endpoint
            // `https://account.venmo.com/payment-link?...` (HTTP 200), and that page is what
            // hands off to the venmo:// app scheme on mobile.
            // Which Venmo URL actually works from an email (all three tested 2026-12-30):
            //
            //   https://venmo.com/?txn=pay&recipients=USER
            //       -> HTTP 202, zero-byte body. An empty JS shell, no pay page. Dead.
            //   https://venmo.com/USER?txn=pay
            //       -> 302 to account.venmo.com, which then 307s to venmo://paycharge?... on a
            //          PHONE. Mail clients and in-app browsers block custom schemes, so the
            //          tap does nothing. This was the first fix attempt and it still failed.
            //   https://account.venmo.com/payment-link?recipients=USER&txn=pay&note=NOTE
            //       -> 200 on every user agent. Serves the "Sign in to pay Josh Carter"
            //          composer with the recipient and note pre-filled. This is the one.
            const venmoNote = encodeURIComponent("Plex Request: " + subject);
            const venmoRecipient = encodeURIComponent(VENMO_HANDLE);

            // Primary: opens the Venmo APP at Josh's profile.
            //
            // venmo.com/u/<USERNAME> is Venmo's own "share my profile" link. It is a claimed
            // path in apple-app-site-association ("/u/*") and venmo.com is handle_all_urls
            // for com.venmo on Android, so the OS hands off to the app - which then shows
            // the profile with a Pay button. This is the documented way to deep-link to a
            // Venmo profile.
            //
            // Do NOT use venmo.com/payment/ here even though "/payment/" is also a claimed
            // path: the app opens, but it ignores the pay params and lands on the generic
            // Venmo home screen (verified on device 2026-12-30).
            const venmoPayUrl = `https://venmo.com/u/${venmoRecipient}`;

            // Secondary: the web pay composer. Serves "Sign in to pay <name>" with the
            // recipient and note pre-filled and never redirects, so it works in any
            // browser and on any device that will not hand off to the app.
            const venmoWebUrl = `https://account.venmo.com/payment-link?recipients=${venmoRecipient}&txn=pay&note=${venmoNote}`;

            // HTML-escape before anything goes into an href or into the body. A raw '&'
            // between query params is invalid HTML and email sanitizers (Gmail especially)
            // can mangle the link; a title with '<' or '"' can break the markup.
            const escapeHtml = (s) => String(s)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');

            // Poster: the real artwork for this title, when the payload carries one.
            // The whole block is omitted when there is no image so the email never shows a
            // broken-image placeholder. TMDB's terms require the attribution notice when
            // their artwork is displayed, so it travels with the poster — but it sits in
            // the footer, where it cannot break up the poster-to-title relationship.
            const posterSrc = (typeof payload.image === 'string' && /^https?:\/\//i.test(payload.image))
                ? payload.image
                : '';
            const posterBlock = posterSrc
                ? '<a href="' + escapeHtml(posterSrc) + '" target="_blank">'
                  + '<img class="poster" src="' + escapeHtml(posterSrc) + '" width="150" alt="'
                  + escapeHtml('Poster for ' + subject) + '" style="display: block; width: 150px; '
                  + 'max-width: 150px; height: auto; margin: 0 auto; border: 0; border-radius: 8px;"></a>'
                : '';
            const tmdbAttribution = posterSrc
                ? '<p class="text-muted" style="padding-top: 12px; font-size: 12px; line-height: 18px; '
                  + 'text-align: center; color: rgba(255,255,255,0.55);">This product uses the TMDB API '
                  + 'but is not endorsed or certified by <a href="https://www.themoviedb.org/" '
                  + 'target="_blank" style="color: rgba(255,255,255,0.55); text-decoration: none;">TMDB</a>.</p>'
                : '';

            // Render the email template with the actual values.
            // Replacer FUNCTIONS, not strings: String.replace() treats '$&', "$'", '$$' in the
            // replacement as substitution patterns, so a title containing '$' would corrupt
            // the rendered email.
            // Contact line for the footer. Built from SMTP_USER so the address shown to
            // the recipient can never drift from the account the mail actually comes from.
            // No opt-out mechanism: the tip ask is a one-off on a private server.
            const contactEmail = (SMTP_USER || '').trim();
            const contactBlock = contactEmail
                ? '<a href="tel:+17158286179" style="color: #00d4ff; text-decoration: none;">(715) 828-6179</a>'
                  + ' &middot; <a href="https://jjctech.net" target="_blank" style="color: #00d4ff; text-decoration: none;">jjctech.net</a>'
                  + ' &middot; <a href="mailto:' + escapeHtml(contactEmail) + '" style="color: #00d4ff; text-decoration: none;">'
                  + escapeHtml(contactEmail) + '</a>'
                : '<a href="tel:+17158286179" style="color: #00d4ff; text-decoration: none;">(715) 828-6179</a>'
                  + ' &middot; <a href="https://jjctech.net" target="_blank" style="color: #00d4ff; text-decoration: none;">jjctech.net</a>';

            const emailContent = EMAIL_TEMPLATE
                .replace(/\{\{POSTER_BLOCK\}\}/g, () => posterBlock)
                .replace(/\{\{TMDB_ATTRIBUTION\}\}/g, () => tmdbAttribution)
                .replace(/\{\{CONTACT_BLOCK\}\}/g, () => contactBlock)
                .replace(/\{\{SUBJECT\}\}/g, () => escapeHtml(subject))
                .replace(/\{\{VENMO_URL\}\}/g, () => escapeHtml(venmoPayUrl))
                .replace(/\{\{VENMO_WEB_URL\}\}/g, () => escapeHtml(venmoWebUrl))
                .replace(/\{\{YEAR\}\}/g, () => new Date().getFullYear().toString());

            // Plain-text alternative for clients that do not render HTML. Without it a
            // text-only client gets nothing but the raw markup.
            const textContent = [
                `Now Available: ${subject}`,
                '',
                'Ready to stream on the JJC Plex server.',
                '',
                'Enjoying it? A small tip goes a long way.',
                'Optional - every bit covers storage and bandwidth.',
                '',
                `PAY WITH VENMO: ${venmoPayUrl}`,
                `PAY ON THE WEB: ${venmoWebUrl}`,
                '',
                'JJCTech - Eau Claire, Wisconsin',
                '(715) 828-6179 - jjctech.net'
                + (SMTP_USER ? ` - ${SMTP_USER}` : ''),
                '',
                "You're receiving this because you have a Plex account.",
                'Replies to this email are not monitored.',
            ].join('\n');

            try {
                await transporter.sendMail({
                    from: EMAIL_FROM,
                    to: userEmail,
                    subject: `Now Available: ${subject}`,
                    html: emailContent,
                    text: textContent,
                });
                console.log(`Email sent to ${userEmail}`);
            } catch (error) {
                console.error('Error sending email:', error);
            }

        } else {
            console.log('No user email found in payload.');
        }
    }

    res.status(200).send('Webhook processed');
});

app.get('/', (req, res) => {
    res.send('Plex Payment Service Running');
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

