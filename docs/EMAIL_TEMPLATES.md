# Transactional email templates

attnd.io builds emails in backend TypeScript and sends `html` and `text` directly
to Resend. No dashboard template, template ID, import, new package or database
migration is required for the email design.

- `backend/src/lib/email.ts`: attendance and booking confirmations, operator
  invitations, monitor credentials and generic notifications.
- `backend/src/lib/email-layout.ts`: common table layout, detail cards, code
  cards, buttons, inbox preview and plain-text alternative. Dynamic values are
  escaped as text; only absolute HTTP/HTTPS destinations become action links.
- `backend/src/lib/email-logo.ts`: the attnd.io mark as a small inline PNG. It is
  sent as a CID attachment (`cid:attndio-logo`) with every email, so no remote
  image host is needed and the logo still renders in clients that proxy images.
- `backend/src/lib/email-copy.ts`: recipient-localized subjects and chrome
  (`en`, `es`, `ru`, `hy`; other locales fall back to English).

Attendance announcement tests use the generic notification builder; their
localized test prefix and recipient selection remain in the attendance worker.
Announcements use the organizer's message as written, with HTML characters
escaped before converting line breaks.

Keep using the existing sender/outbox. Do not call Resend directly from routes:
rate limits, quiet hours, send logs, encrypted attendance payloads and provider
idempotency keys are handled there. `Mail.text` is optional for compatibility
with older frozen outbox payloads. Retries send the previously frozen content;
they do not regenerate it using a newer template.

Changes take effect when the backend loads the updated code: `npm run
backend:dev` normally reloads automatically. A compiled deployment needs
`npm run backend:build` and a restart (or a Docker image rebuild/redeploy).
Already frozen outbox emails retain their previous design on retry.

Focused regression checks, from `backend/`:

```sh
npm run typecheck
npm exec -- vitest run --config tests/vitest.config.ts tests/email.test.ts tests/email-layout.test.ts tests/email-template-transport.test.ts tests/notification-delivery.test.ts
```

The layout uses inline CSS, system fonts and presentation tables, including an
Outlook fixed-width wrapper. No remote image, font, script or tracking pixel is
required. Browser previews verify layout, but actual mail-client rendering can
still vary (especially dark mode and older Outlook versions).
