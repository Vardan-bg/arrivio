# Embedding an attendance registration form

Website embeds are a **Business/Premium** owner feature. The public embed page asks
`GET /api/attendance/occurrences/:id/embed`; when the queue owner's plan does not include
`attendance_embed`, it shows a neutral "embedding is not enabled" card and does not render the
registration form. The owner settings screen shows the upgrade path instead of the snippet.

Organizers can place an attendance date's RSVP form on their own website with an iframe. The
embedded page is served by attnd.io; the visitor never leaves the organizer's page and no account
is required.

## Setup

1. Open the attendance event's management page and find an unfinished date.
2. Choose **Embed** on the date row.
3. Copy the iframe snippet and paste it where the form should appear.
4. Use **Open embed preview** to check the live page.

The snippet is:

```html
<iframe src="https://attnd.io/en/embed/event?eventId=<date-uuid>"
  title="Event registration" width="100%" height="640"
  style="border:0;width:100%;max-width:720px" loading="lazy"
  referrerpolicy="no-referrer"></iframe>
```

Replace `/en/` with another published locale to change the page language. The snippet uses the
public site origin configured at build time (`EXPO_PUBLIC_SITE_URL`), so a production build points
at the real host rather than localhost.

## What the embedded page contains

- Event title, date and venue, and remaining spots.
- Guest RSVP form (name, email, optional phone, going/maybe).
- Confirmation with the QR pass and recovery code; no account is created.
- For a finished or cancelled date, the finished message and the organizer's next active date.

The page intentionally has no site header, navigation, share row, support bubble or location
prompt. It is `noindex` and cannot be reached from the normal app navigation.

## Host requirements

- The host page's Content-Security-Policy, if any, must allow the attnd.io origin in `frame-src`
  (for example `frame-src https://attnd.io`).
- The iframe is responsive up to 720 px; it scrolls inside the fixed 640 px frame. There is no
  auto-resizing JavaScript loader yet.
- HTTPS is strongly recommended; the RSVP endpoint is rate-limited by IP and by guest email, the
  same as the public event page.

## Boundaries

- Attendance events only. Booking-queue forms are not embeddable in this version.
- No per-organizer colors, fonts or field configuration.
- No clickjacking protection beyond the public, low-risk RSVP form: any site may frame it, which is
  the intended embedding behavior. Do not add private or account data to the embedded page without
  revisiting that decision.
- A finished date stays a finished date. Create a new date for a new event.
