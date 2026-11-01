# Support chat

Bot operating principles and rollout: [SUPPORT_BOTS_PLAN.md](SUPPORT_BOTS_PLAN.md).
Reviewed product workflows and freshness checks:
[support knowledge](../support/knowledge/README.md). The knowledge foundation
supplies reviewed instructions. The Crisp integration below controls participation;
anonymous chat sessions never authorize private account lookups.

## Crisp website bot

The platform dashboard's Overview tab has a **Support bots → AI bot replies in all
chats** switch. Only platform administrators can read/change it through
`GET/PATCH /api/admin/support-bot/settings`. The database stores it per configured
Crisp workspace in backend-only `crisp_bot_settings`; no restart is required.
It gates every automated Crisp reply, including reviewed answers that do not use
an AI provider. Human chat remains available. Turning it back on preserves
conversation stop/handoff flags and the existing pilot/live configuration.

Pausing discards pending/frozen unsent replies, suppresses generation already in
progress and does not queue questions received while off. Re-enabling answers
only fresh questions. A send that has already begun settles before the pause is
acknowledged; shared database locks protect this boundary across worker processes.
Workspace revisions prevent an old generation from surviving a quick off/on cycle.
The UI waits for confirmed state and re-reads after uncertain save responses.

Migration `20261105000200_crisp_bot_global_control.sql` is additive and applied
locally only. Apply it before starting the new backend; absent workspace rows
retain existing behavior. To roll back to an older backend, first set its
`CRISP_BOT_MODE=off` and stop/restart all bot workers: old code does not enforce
this new database control. Keep the table and its state for a later forward rollout.

The user-facing assistant replies inside the existing Crisp bubble. It uses only
workspace API credentials with `X-Crisp-Tier: website`: no Marketplace/plugin.
Website token setup: Crisp Settings → Workspace Settings → Advanced configuration
→ API Token → Generate Token. Save the identifier/key in backend `.env.local`,
never in `EXPO_PUBLIC_*` variables or source control.

Backend settings (see `.env.example`): `CRISP_WEBSITE_ID`,
`CRISP_TOKEN_IDENTIFIER`, `CRISP_TOKEN_KEY`, `CRISP_WEBHOOK_KEY` (random 32+ chars),
`CRISP_BOT_ENCRYPTION_KEY` (random 32+ chars, keep stable),
`CRISP_BOT_MODE=live` enables automatic replies to new conversations in this workspace;
no per-device or per-session enrollment is needed. Default mode is `off`.
`pilot` optionally restricts replies to `CRISP_BOT_SESSION_ALLOWLIST` (comma-separated
session IDs) for isolated testing. Human handling, explicit stop requests and
delivery safeguards still pause individual conversations. Changes require restarting
the backend. The local schema migration is `20261105000100_crisp_support_bot.sql`;
apply it before enabling. It has not been deployed to hosted Supabase.

Create a Website Hook under Advanced configuration → Web Hooks:
`POST https://<backend>/api/support/crisp/hooks?key=<CRISP_WEBHOOK_KEY>`.
Subscribe to `message:send`, `message:received`, `session:set_state`,
`session:removed`. Website Hooks are unsigned and have no delivery retries.
The endpoint checks the secret and workspace, commits its encrypted inbox before
acknowledging, and never generates inline. Loggers strip query values. Reverse
proxies must likewise omit query strings and request bodies. For a temporary
local tunnel expose a webhook-only relay, never the entire development API;
disable tunnel request inspection and remove the temporary hook after testing.

The database stores durable conversation revision/disable reason, role/type
hints, numbered topic choices, walkthrough progress, and encrypted pending input/frozen output. These
tables are RLS locked and inaccessible to anonymous/authenticated client roles.
The worker starts with Fastify when live/pilot is configured and stops on
app shutdown. Expired/superseded pending input is cleared; frozen output expires
after seven days. Minimal dedupe keys and disabled conversation markers persist
so a delayed hook or restart cannot silently reactivate the bot. Deletion hooks
clear all stored input/output/context for that conversation.

Visitor stop/human requests and operator replies or notes durably pause replies.
An explicit visitor request pauses immediately and queues one durable acknowledgment;
later visitor messages cannot resume automation or erase that acknowledgment. Negated,
quoted and hypothetical requests do not pause the bot. Operator takeover still suppresses
the acknowledgment. The bot does not assign an agent or promise response times.
Recognized Spanish, French, Russian and Armenian direct requests also pause replies;
the literal command “human” remains available in every chat language.
It also checks Crisp state, assignment, recent typing,
and the latest messages before and after generation. The visitor message must
match Crisp's authoritative content/fingerprint. Missing history, another bot,
blocked/resolved conversations, API failures or uncertain delivery pause the bot.
Website Hooks cannot report an operator merely opening the conversation. Remote
takeover and an outbound request can still race after the final check; no remote
API supplies a shared transaction with our database.
Local conversation pauses hold the conversation lock through dispatch/reconciliation,
so their acknowledgment waits for an already-started send. Delayed controls older than
an authorized resume are ignored; deletion hooks still purge the conversation.

Each outbound reply is frozen with a numeric fingerprint and self markers before
network submission. Delivery is confirmed through a single-message lookup.
Ambiguous sends/interrupted claims pause instead of resending. A later missing
webhook is not repaired by polling all workspace conversations. Up to 20 replies
per conversation/hour are allowed. The limit sends one temporary cooldown notice and
accepts new questions automatically after the quota window clears; explicit human/stop
controls remain available. Attachments or oversized text receive a text-only limitation
without disabling the chat. Source copy is English; reviewed copy and generated replies
use the saved support language, with reviewed English fallback during translation
outages. Physical native-device proof remains release work.

Visitors may give role, event type and platform together (for example, “I'm an
owner using attendance on Android”). These remain self-described relevance hints.
Ambiguous or retracted hints require clarification. A new question is not silently
treated as an answer to the previous guide's context question. Native platform
hints are passed through to guide eligibility; physical-device verification is
still a separate release gate.

Chat replies never list possible topics or ask for topic numbers. Greetings invite
the visitor's question; an unclear request asks what they want to do and where they
are stuck. Explicit self-booking requests (including “how to schedule a ticket in a
queue”) use the reviewed customer booking guide even without an AI provider. An
owner can also book for themselves; an account role does not imply organizer intent.

General questions use eight reviewed explanations, including account requirements,
password help, cancellation, finding bookings and checking current prices. The AI receives
their factual paragraphs and the complete six procedural guides. Generated answers need
valid source IDs and a separate factual-support check within the existing total deadline.
A failed or unavailable check falls back to reviewed copy or an honest limitation.
A how-to request still selects an approved procedural guide.
Ambiguity can produce one natural clarification, rendered as written. Clear
unsupported questions get an honest limitation rather than repeated requests to
rephrase or an automatic human handoff. The bot also explains its identity plainly.

Replies must cite known explanation entries internally and pass length/plain-text
checks; invented sources, URLs, menus, currency amounts and common claims of having
performed actions are rejected. These checks supplement grounding instructions;
they do not prove semantic correctness of every model-generated sentence. Real
model evaluations cover overview wording, event use cases, organizer follow-ups,
unsupported calendar integration and unknown plan pricing. Exact reviewed FAQ
examples retain a provider-independent fallback. Conversation state keeps only
the prior answer's source IDs/revision for follow-ups, not a raw message transcript;
source context is discarded after a knowledge revision changes. A bounded slice of recent
authoritative Crisp messages is passed transiently for follow-ups; credential-bearing
messages are excluded and no raw transcript is added to our conversation context JSON.
Equal timestamps no longer invalidate every message in a burst. The newest durable
revision supplies the answer, with earlier fragments available as context. Walkthrough
progress survives troubleshooting and acknowledgments; natural phrases such as "ok, next"
advance the reviewed step. A different workflow or takeover ends the walkthrough.

### User-wide support language

`support_language_preferences` stores one support language per authenticated account;
anonymous visitors use an opaque browser/device subject. Crisp receives only a signed,
expiring language-context token, never the account ID. Every turn reads the current
preference, so it applies across conversations and devices rather than belonging to
one Crisp session. App-language refreshes update `app_locale` but never overwrite `locale`.

The first visitor message initializes `locale` from its language; ambiguous input uses
the selected app language. An explicit request to switch updates that preference.
An occasional message written in another language does not switch it. Reviewed replies,
greetings, walkthroughs and limitations are localized too; route URLs and quoted navigation
commands remain usable. If translation is unavailable, reviewed English help is retained
without changing the saved preference.

Future bot-initiated campaigns must call `initializeSupportLanguage` with `speaker: 'bot'`
before composing their first message. An existing preference wins; otherwise the helper
uses the last selected app language recorded in `app_locale` (or an explicit current app
locale supplied by the caller). This is covered by database tests. No proactive or
promotional messages are enabled by this feature.

Migration `20261105000300_support_language_preferences.sql` is additive and applied locally
only. Deploy it before the new backend; older app versions continue without language
metadata. A code rollback can leave the private preference table intact to preserve data.
There is no destructive backfill: an older user without a preference is initialized on
their next processed visitor turn using the earliest available visitor message. Detection
outages leave the language unset and retain who spoke first, so a future campaign cannot
overwrite a pending visitor-first choice. The table has RLS and no direct client privileges.

### Signed-in account context

`POST /api/support/crisp/context` authenticates the app session and reads profile
roles (including database-bound monitor accounts) plus the existing effective
owner and consumer entitlements. It issues a
five-minute HMAC assertion bound to the configured workspace and current Crisp
session. The app refreshes it every two minutes and attaches it as `attndio-context`
session data. No account ID, email, app access token or payment details are included.
The worker reads session metadata and verifies the signature/session/expiry on each
turn. Missing, tampered, expired or unavailable context leaves the visitor anonymous.
Verified context is passed to the selector and can satisfy a guide's role question;
self-described task roles remain separate hints. Neither kind grants authorization.
The snapshot is not saved in our conversation JSON or displayed in replies.

Sign-out and account switches clear the assertion and reset the chat. Offline
sessions can retain their last snapshot until its five-minute expiry; role and plan
changes appear on the next refresh. Both subscription kinds report effective plan,
free/active/expired state and expiry, rather than a paid plan that has already expired.
Web publishes context on session load; native attempts it on open and periodic
refresh. Native device timing remains to be verified before release.

After a guide, “walk me through it” starts a reviewed step at a time. “Next” or
“done” advances, “back” goes back, “repeat” repeats, and “all steps” returns the
full guide. The request survives missing-context questions. Progress is saved in
the same conversation transaction as the frozen reply, survives process restarts,
and is never a claim that the app action completed. New questions leave the
walkthrough; paused conversations cannot resume by saying “continue”. A changed
knowledge source revision restarts a walkthrough at its first step. Only reviewed
guide text supplies the instructions, prerequisites, cautions and outcome.

Admin-only controls: `GET /api/admin/support-bot/conversations` reports state;
`POST /api/admin/support-bot/conversations/:session` with `{ "enabled": false }`
pauses, or `{ "enabled": true }` explicitly resumes an eligible idle session.
Both require app authentication and `is_admin`. Resume clears dialogue hints and
supersedes pending old questions. Existing assignment/resolution still prevents
sends. There is no new customer-facing page for these controls.
Test apps never start this background worker, even when the developer environment
enables live replies; focused worker tests use explicitly injected mock clients.

Official setup and constraints:
[website tokens](https://docs.crisp.chat/guides/rest-api/authentication/website-token/),
[website hooks](https://docs.crisp.chat/guides/web-hooks/website-hooks/),
[event reference](https://docs.crisp.chat/references/web-hooks/v1/).

## Support assistant preview

The internal development harness remains at `/<locale>/admin/support-bot` and
is not linked from the app menu. It is separate from the Crisp conversation and
is not the customer support interface. API requests require both
authentication and `is_admin`; the UI guard is not the authorization boundary.

Six workflows and three explanations are available in this internal harness.
Free-text questions use the configured chat provider chain to select a workflow
or compose a grounded explanation. Procedural instructions still render from
the reviewed bundle. Missing task context asks for clarification. Provider failures
use reviewed FAQ copy when available or honest limits; weak keyword matches never
become automatic factual answers. Customer Crisp replies never display topic menus.
The whole provider chain has a 10-second deadline, at most three attempts, and
512 output tokens per attempt. The API permits one active request and at most
20 requests per minute per administrator. Visitor text/provider errors are not
included in decision logs. Clear credential/private-account requests bypass AI.

Reviewed workflow and fallback copy is English; generated factual answers use the
visitor's language. There are no private reads, domain writes, or attendee
messages. The stop action pauses the preview; role/type changes cannot undo it.
New conversation explicitly resumes. Changing context or opening human support
suppresses late in-flight answers. Preview conversations live only in memory;
refreshing the page starts a new preview. Durable takeover for actual Crisp
conversations remains a separate production gate.

**Open human support** pauses the preview before opening the existing Crisp
widget. It does not transfer the transcript, assign an operator or promise a
response. No webhook credentials or automated Crisp sends are enabled here.

Development preview: web `http://localhost:8082/en/admin/support-bot`, API :3001,
local Supabase. The isolated API launcher invokes `buildApp` without starting
delivery/job schedulers. Real web checks cover sign-in, topic answers, free-text
matching (or safe degradation), refusal, stop/context behavior and phone width.

Web and native use Crisp workspace `a176dee2-7cfc-4d59-875e-a63e3d226d0e`.
The floating chat bubble stays visible throughout the app; there is no toolbar
icon. Web initializes Crisp's own collapsed launcher after authentication has
resolved. Native renders an app-owned bubble above the bottom safe area and only
loads Crisp when chat is opened. Static rendering does not load Crisp.

Web uses `crisp-sdk-web`, wrapping the supplied loader snippet. iOS and Android
use the official `crisp-sdk-react-native` Expo module (autolinked). Expo SDK 57's
OS minimums already exceed the SDK requirements; no OS overrides are needed.
Rebuild the development/release app after installing dependencies. Expo Go and
older development builds still start; opening chat displays an unavailable message.
The native adapter probes `ExpoCrispSdk` with `requireOptionalNativeModule` before
importing the SDK, avoiding Expo's error overlay in builds that lack the module.
Native chat uses the device language; web uses the app language at first open.

**Diagnosing "chat could not open" on a device.** The user-facing sentence is the
same for every failure, so the adapter carries a machine reason, shown under the
copy in development builds only: `support_build_required:expo-go` (Expo Go can
never load the native module), `support_build_required:no-native-module` (the
installed binary predates the dependency), `support_unavailable` (the
`/api/support/crisp/identity` request failed; signed-out chat never calls it, so a
`signed-out` failure is always native) and `support_restart_required` (see below).

**Android chat can die after a JS reload (vendor limitation).** Crisp's Android
SDK keeps strong references to the event/logger bridges of the module instance
that registered them first and offers no `removeLogger`; expo-modules-core
destroys the previous runtime's module registry on reload. Whether that breaks
the next `configure` depends on whether the stale bridge already emitted before
the reload, so a reload usually works and occasionally fails with
`IllegalArgumentException: Cannot create an event emitter for module class
expo.modules.crispsdk.ExpoCrispSdkModule that isn't present in the module
registry. Available modules: []`. JavaScript cannot unregister those bridges, so
the adapter maps exactly that cause to `support_restart_required`: restart the
app. Release builds are unaffected (a launch never reloads JavaScript; an OTA
update applies on the next process start). Deliberately **not** patched: routing
the vendor bridges through a static live-module holder would fix it, but it costs
a `patch-package` dependency plus a native rebuild for a dev-only symptom.

Unsigned-in chat is anonymous. Signed-in chat attaches the verified role/plan
snapshot described above and restores the account's Crisp history across devices.
`POST /api/support/crisp/identity` authenticates the app session and returns only
that account's private random continuity token and account email for the configured workspace. The
token is persisted in the backend-only `support_chat_identities` table, with RLS
and no anon/authenticated privileges. Account IDs supplied by a client never select
another token. Tokens are bearer credentials: keep them out of logs, session custom
data and model inputs. The authenticated account email is supplied to Crisp's user
email field so signed-in people are not asked for it again; it is not used as a
continuity token and is not added to the bot's model context. No phone or app access
token is sent to Crisp.

Web sets the continuity token before loading Crisp; native sets it before showing
chat. Both prefill the account email before opening chat and clear the token before
resetting on sign-out/account changes. Switching accounts restores the new account's
own history and email. Requests
from a previous account are discarded, including responses pending a native session read.
Startup makes at most three attempts after transient failures; retries are cancelled on
account/locale changes or unmount. Credential filtering includes API keys, recovery URLs
and quoted JSON credential fields before language detection, history or answer generation.
Failed identity requests can be retried,
and signed-in chat does not silently start an anonymous history when identity is
unavailable. Anonymous sessions remain device-specific. A missing ownership marker
resets an old session before first use. Crisp's own cookie/privacy behavior applies.

Separate anonymous/device histories created before this feature are not automatically
merged. Session merging is not enabled. Migration
`20261105000400_support_chat_identities.sql` is additive and applied locally only;
deploy it before the new backend. A code rollback may leave the table intact, keeping
tokens stable for a later upgrade. Existing older clients continue with device-local
sessions until updated. Native behavior is covered by adapter tests; a real-device
native release still needs its own device check.

In Crisp, disable **Lock the chatbox to website domain** for the mobile SDK
(Settings → Website Settings → Chatbox & Email Settings → Chatbox Security).
See the [official native setup](https://docs.crisp.chat/guides/chatbox-sdks/react-native-sdk/).

Chat push notifications are not enabled. They require separate APNs/Firebase
credentials in Crisp and coordination with the existing Expo notification flow.
Before release, verify on iOS and Android: open/close chat, offline retry, send a
message to the expected inbox, reopen conversation, and switch/sign out accounts.
No test message is sent automatically.

## Local development startup

`npm run backend:dev` (also `backend/npm run dev`) checks Crisp settings before
starting. Warnings name missing settings without logging credentials. Keep the
workspace and bot settings in the main checkout's `backend/.env.local`; settings
in a temporary worktree do not configure the main server. Restart after editing.
The identity and language 503 responses indicate missing workspace/bot settings,
not a failed ngrok tunnel. The app must point at the running backend port.

Ngrok is needed only when Crisp must deliver hooks to a local backend. It is not
started automatically: its relay target and the Website Hook URL must match the
current backend. Expose only the webhook relay, with request inspection disabled.
The startup reminder does not enable bot replies or change the admin switch.

Support chat and its background synchronization are suppressed on operator and
monitor routes, including their sign-in screens. Leaving these screens restores
support on customer and owner pages.
