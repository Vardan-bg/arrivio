# Reception printing

Owners enable **Print automatically** under **Entrance monitor** in queue/event
settings (also offered during creation). Save applies this queue-wide policy to
all entrance machines. The hint shows the printer setup address to open on the
monitor machine, signed in with that queue's monitor account.

The **QR scanner device** checkbox under **Entrance monitor** is unchecked by
default. Enable it to show **Scan QR** on that queue's entrance monitors; leave it
off for code-only terminals. Open entrance monitors refresh this setting every
15 seconds without clearing an entered code; disabling it also closes the scanner.
Operators always retain QR scanning.

The main monitor view has no printer setup button, selection or test controls.
Two launcher files are provided per browser. **Firefox** prints without the
print-preview flash; Chrome and Edge may flash the preview briefly.
**Entrance Monitor Setup** opens the monitor sign-in with the `printer=1`
destination, which continues to **Printer setup** at
`/{locale}/monitor/{queueId}/printer` in a normal browser window, so the system
print dialog (and its paper choice) is available. **Entrance Monitor** opens the
queue's monitor sign-in in fullscreen kiosk mode and continues to the console
after sign-in. The setup file has no link to the monitor page: close it after
configuring, then run the monitor file. The monitor role/queue guard protects
the setup route; disabled printing redirects back to the console. Printer and
badge-name preferences save immediately for that queue
on that machine. They never set the queue's automatic-print policy.

- Booking / legacy queue: print automatically after successful walk-in issue or
  ticket confirmation (keypad or QR). Repeat confirmations in the current tab
  do not print again. Print failures offer a retry without repeating admission.
- Attendance: the entrance terminal has a touch code keypad and optional QR scan, without
  the staff roster or registration/export tools. A successful check-in shows only
  that attendee's name and can print a badge automatically. It clears after 30
  idle seconds or **Next attendee**. Duplicate or failed check-ins do not print
  automatically; an explicit badge print/reprint and print-only retry are available.
  In the operator console, each Going attendee has **Print badge**, and
  **Print a blank badge** is available without a registration. Badge names can be
  the attendee's name or an empty writing line. Missing names produce a writing
  line, never an email address. Badges contain no pass or recovery credentials.
- Automatic printing is off initially. Every automatic action reads the latest
  queue policy; legacy device-local toggles cannot enable it. It runs only for actions on this device;
  online bookings and registrations do not trigger an unattended print job.
- Print failures leave the ticket / check-in intact. Retry printing, not admission.

Web and Android use the system print dialog for printer, media and copy selection.
Ordinary browser printing cannot silently select a printer. Dedicated desktop
browsers can be configured for silent printing (see below). iOS can remember an
AirPrint printer for this queue on this device.
Only printers supported by the operating system's print service are covered;
direct ESC/POS, USB and vendor-specific Bluetooth protocols are not implemented.

Receipts are self-contained HTML with escaped text. **Paper size** on the setup
page offers 58 × 100 mm / 80 × 100 mm tickets, 90 × 60 mm badges, a business
card (2 × 3.5 in = 50.8 × 88.9 mm), and A4, plus custom width, page length and
margins. Tickets default to 80 × 100 mm; badges default to 90 × 60 mm, both
with 3 mm margins. Content fits the printable width. Custom edits must be saved
before testing. Settings stay per queue and machine.

Web passes the requested dimensions with CSS `@page size` and native printing
also passes expo-print's HTML dimensions (millimetres converted to 72-PPI units).
These are document-size requests, not printer-driver configuration. Match the
physical printer's paper/roll defaults and print dialog to the saved size and
use 100% scale. Roll jobs use a fixed saved page length; long content can
paginate. Driver media support, printable margins and cutting remain device
settings. Test with the actual printer.

The receipt sets `@page margin: 0` and applies the saved margin as body padding.
Chrome draws its date/URL/page-number headers only when the page margin leaves
room, so this suppresses them on every paper size, including A4 and 80 mm. The
launcher additionally locks `PrintHeaderFooter` off for the kiosk profile.

**Paper size in silent printing.** A normal print dialog honors the selected
paper size, so a test print from the **Setup** launcher (a normal window) is the
reliable way to check the receipt layout. The **Monitor** launcher uses
`--kiosk-printing`, which bypasses that dialog and reuses the profile's saved
print media; the saved attnd.io paper size only shapes the document and does not
change the printer default. If kiosk prints come out on A4, set the receipt
paper (for example 80 × 100 mm) as the default media for that printer in the
operating system/driver. Browsers cannot change printer defaults from a page.

## Printing without confirmation

Chrome and Edge desktop 144+ support the `SilentPrintingEnabled` browser policy.
With it enabled, print preview closes automatically and the browser prints to
its default printer with default settings. Configure the actual ticket printer
and matching paper size as defaults first; a default Save as PDF destination
saves files instead of producing tickets. attnd.io's **Print automatically**
controls when to issue a print job; it cannot enable browser policies itself.
No silent-printing policy is installed. A paper-aware launcher writes only the
per-user default-page-size value described below. Firefox uses its own silent
mode and does not show the print-preview flash (see below).

### Entrance Monitor launchers

Download the **Firefox** pair or the **Chrome/Edge** pair, each with **Entrance
Monitor Setup** and **Entrance Monitor** (Windows `.cmd` or Linux `.sh`), from
**Entrance monitor** in queue settings or from the monitor's Printer setup page.
Firefox is listed first. Both pairs embed that queue's public monitor URL and use
a separate dedicated browser profile. No login credentials are embedded.

- **Setup** opens the queue's monitor sign-in and continues to the printer page
  in a normal window. It has no link to the monitor page. Sign in as the
  monitor, choose and test the printer, then close the window.
- **Monitor** opens the same queue-specific monitor sign-in with
  `--kiosk --kiosk-printing` (Firefox: `-kiosk`) and continues to the console
  after sign-in. Both launchers therefore link to
  `/{locale}/monitor/{queueId}/sign-in`, never the generic account sign-in.

A launcher downloaded from **Printer setup** also embeds the saved paper size.
On Windows it writes Chrome's per-user `PrintingPaperSizeDefault` policy
(`HKCU\Software\Policies\Google\Chrome`, custom size in micrometres) before
starting the browser. Chrome then uses that as the default page size for the
dialog and for `--kiosk-printing`, provided the selected printer advertises
that media; otherwise Chrome ignores the policy and the driver default wins.
The same launcher sets `PrintHeaderFooter` to false, removing the browser's
page number and page URL (the setting is then locked for that Windows user).
It also updates the `AttndioKiosk` profile's last-used print state
(`print_preview_sticky_settings`) to the matching driver media. That matters
because `--kiosk-printing` reuses the profile's saved print settings: if the
last test printed A4, silent jobs keep using A4 even when the document asks
for another size. The launcher matches the saved dimensions against the
printer's media list and backs up `Preferences` before writing. Chrome must be
closed (the launcher warns and skips the edit otherwise).

This does not change the printer-driver default, needs no administrator
rights, and affects every Chrome profile of that Windows account — suitable
only on the dedicated entrance machine. Set the driver's own default media
(and, if Chrome still ignores it, pick the named media such as
`Business Card 2x 3 5` once in the dialog) for named driver sizes.

On Linux the launcher writes the same policy JSON to a managed policy
directory only when one is writable; otherwise set the paper as the printer
default in CUPS. Downloads from the queue manage page have no saved paper and
do not set any policy; re-download from the printer page after choosing the
size. Use a LAN/Tailscale/hosted URL reachable from the entrance computer; a
localhost URL only works on the application host.

### Firefox launchers (no preview flash)

The Firefox pair uses a separate `AttndioFirefox` profile. Setup writes
`print.always_print_silent=false` once so the printer and paper can be chosen;
Monitor writes it true, adds `-kiosk`, and sets
`print.show_print_progress=false`. The launcher also blanks browser
headers/footers and page margins and disables first-run/update prompts. Firefox
stores per-printer paper settings in that profile: choose the printer and paper
once in Setup, then Monitor prints silently with them. No Chrome policy or
`Preferences` editing is involved. Firefox rendering can differ from Chrome;
verify the receipt and test the physical printer.

Windows discovers Chrome in its standard per-user/Program Files locations,
registered App Paths, then PATH. Firefox uses the standard Mozilla installation
locations and PATH. Linux tries `google-chrome`, `google-chrome-stable`,
`chromium` and `chromium-browser`, and Firefox/Firefox ESR on PATH. Set
`ATTNDIO_CHROME` or `ATTNDIO_FIREFOX` to a full executable path for nonstandard
installations. The launchers do not install a browser or close any existing
browser windows. Downloads from the printer page write only the per-user values
described above.

First run **Entrance Monitor Setup** from the dedicated profile. Sign in as the
monitor, configure and test the physical default printer and paper, then close
the window. Test prints there use the system print dialog, so choose the
receipt paper in it. Silent printing in **Entrance Monitor** does not read that
dialog choice: it reuses the profile's saved media, so set the receipt paper as
the printer/OS default before relying on automatic printing. Browser login and
device-local preferences from your regular profile are not inherited. Close the
Setup window before starting Monitor so the browser starts with its kiosk/silent
settings. Both files of a browser pair share that browser's profile; Alt+F4
exits kiosk mode. After the first manual sign-in, attnd.io restores the saved
monitor session on later launches while its token is valid (currently 7 days
from sign-in). Expiry, signing out or clearing the profile requires another
sign-in. The files never store a password or bypass authentication.

```powershell
& '.\Entrance Monitor Setup (Firefox).cmd'
& '.\Entrance Monitor (Firefox).cmd'
& '.\Entrance Monitor Setup.cmd'
& '.\Entrance Monitor.cmd'
```

```sh
bash 'Entrance Monitor Setup (Firefox).sh'
bash 'Entrance Monitor (Firefox).sh'
bash 'Entrance Monitor Setup.sh'
bash 'Entrance Monitor.sh'
```

Generic versions are included under `public/launchers/` (setup and monitor for
each platform and browser; Firefox files first); they ask for the monitor URL
when run. Page-generated downloads already contain it. Flatpak or other
restricted Linux packages may need a permitted profile path or a standard
Chrome installation. Actual browser and physical-printer checks remain necessary.
After changing the generator, regenerate these generic files with the backend's
`tsx` runner and `scripts/generate-kiosk-launchers.ts`; regression tests check
that the files match the generator.

Use this on a dedicated entrance machine/browser. Verify configuration and a
real test print there before unattended operation. Normal tabs retain their
usual print interaction unless that browser is configured for silent printing.

References: [Chrome policy definition](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/policy/resources/templates/policy_definitions/Miscellaneous/SilentPrintingEnabled.yaml),
[Edge policy](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-policies/SilentPrintingEnabled),
[CSS page size](https://www.w3.org/TR/css-page-3/#page-size-prop).

Native printing uses `expo-print`. Existing development binaries need rebuilding
with this module included; loading it is deferred until a print action so an old
binary can still open the console and show a print error. A physical printer and
native device check remain necessary before relying on a particular setup.

Apply `20261104000300_monitor_auto_print.sql` before using this feature. It adds
the default-off queue policy and appends it to `queues_with_content` without
changing existing view column order, RLS or grants. Apply it through the normal
local migration workflow. No hosted migration was run.
