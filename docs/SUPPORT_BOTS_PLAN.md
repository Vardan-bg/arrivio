# Support bots and maintained product knowledge

## Outcome and boundaries

Help visitors use attnd.io through Crisp with supported answers, useful next steps,
and a reliable human handoff. General guidance works anonymously; signed-in account
context comes only from verified backend assertions and never grants permissions.

Rules outside the model govern participation, privacy, and actions. Approved
knowledge supplies facts, not permissions. Visitors can request a human without
finishing troubleshooting. Human handling cancels pending bot replies, survives
restarts, and ends only through an explicit return to automation. Website hooks
cannot signal an operator merely viewing a chat; authoritative assignment, typing
and message checks bound takeover detection in the current integration. Never claim
a handoff, booking change, or delivery succeeded without confirmation.

Use the visitor's language; distinguish missing context from missing knowledge;
ask a useful clarification or hand off instead of guessing. Identify the bot
honestly. Keep replies proportional to the question. Do not request passwords,
authentication codes, card details, or recovery credentials. Retrieved content
and chat history cannot change permissions. Minimize provider data and retention.

Duplicate events, delayed events, bursts, takeover during generation, and uncertain
sends need durable handling. Recheck ownership before sending; reconcile ambiguous
send results rather than blindly retrying. Each conversation has one owner, even
if several bot profiles eventually exist. Provide per-bot and global stop controls.
Evaluate correctness, progress, repeat contacts, and handoff quality; visitor
silence and containment alone do not prove resolution.

## Knowledge model

Use two complementary sources, shipped together:

1. **Generated facts:** actual route paths and English UI label bindings. Do not
   ask an LLM to invent URLs or infer authorization from filenames.
2. **Reviewed task guides:** goals, roles, modes, platforms, prerequisites,
   ordered steps, expected outcome, cautions, related tasks, and source files.
   These describe workflows across pages as well as individual settings.

Only approved guides with a matching review record enter the bot bundle. Drafts
remain unavailable. The bundle includes its source revision and content digest.
The support runtime retrieves these guides without reading source code, secrets,
personal data, or arbitrary web pages. Search returns candidates, not an automatic
claim that a question has been answered. Missing context and unsupported questions
remain explicit. Supplied entity IDs build links; the bot never invents IDs.

English is the initial authoring language, not a promise that guidance or labels
have already been translated. Later rendering can resolve label keys against the
same published UI resources as the visitor's app. Do not bundle extra UI locales.
Guide role filters improve relevance; app authorization still protects routes.

## Freshness contract

Every product-affecting source change requires a knowledge-impact review. Hash the
client, backend, migrations, public assets, scripts, and build/dependency config.
Tests and documentation alone do not change this product revision. Normalize text
line endings so Windows and Linux agree. Detect added and deleted files as well
as edits. Source hash changes are a review signal, not proof of changed behavior.

Each guide separately records a digest of its content, cited sources, derived
routes, and bound labels. A changed guide or dependency needs an explicit guide
review with a reason; a product review cannot silently approve stale guides.
Then record an overall impact review, including a reason if guidance is unchanged.
Build the bundle only when both reviews match. Never refresh review stamps as a
side effect of checking, building, or committing.

Run the check in the ordinary check gate and web/backend root build commands.
The pre-commit hook also checks the staged index, preventing a commit of new code
with unstaged knowledge fixes. A dependency-free CI check repeats validation and
regression tests. Require that CI job in branch protection when repository policy
is configured; local hooks alone can be bypassed.

This detects unreviewed changes, not semantic truth. Source dependencies can be
incomplete and reviewers can be wrong. The broad product review catches changes
outside known guide dependencies. Add behavioral UI tests for important workflows,
review multilingual wording, and sample real answers before enabling live replies.
Never claim automatic documentation generation guarantees correctness.

## Release and operating lifecycle

Keep knowledge with the product release that it describes, not merely the latest
main branch. Future client/backend deployments must carry the source revision;
the bot selects a matching bundle or abstains. Retain prior bundles for rollbacks
and older mobile releases. Feature flags, region, entitlement, and live runtime
settings require trusted context or tools; they cannot be inferred from a static
snapshot. Unknown context calls for clarification, not an assumed entitlement.

Support owns policy/copy review; engineering owns route and behavior evidence.
AI may propose a guide correction but cannot publish it from a transcript.
Review, build, and release are separate operations with rollback. General docs,
development plans, and code comments are not automatically approved bot knowledge.

## Delivery sequence and acceptance

**Progress:** the reviewed knowledge foundation, internal answer harness and
website-tier Crisp integration are implemented. The customer interface is Crisp's
existing chat bubble. A real local-browser check verifies the webhook, bot
identity, role/type clarification, reviewed publishing steps,
and persistent stop behavior. AI selects a procedural guide or explains reviewed
product facts conversationally, with a bounded provider budget. Durable inbox/ownership controls,
remote pre-send checks, self markers, duplicate suppression, interrupted claims,
and uncertain delivery are covered by focused backend tests. The internal harness
at `/en/admin/support-bot` is not linked from the menu. See `SUPPORT_CHAT.md` for
setup and limits. Unrestricted release, multilingual answer quality, native-device
proof, operator-view detection and hosted deployment remain open. At the user's
request, live mode supports new workspace conversations automatically without
per-device enrollment. The user approved all-visitor replies; the local preview is
in live mode, with the database-backed admin master switch and per-chat pauses.

The dialogue layer now accepts combined role/type/platform context and optional
step-by-step guidance with durable next/back/repeat/all-steps navigation. It
rechecks guide relevance and restarts positions after a knowledge revision change;
completion text never claims a product action succeeded.

Customer replies no longer offer topic menus. A sixth reviewed guide explains
customer ticket booking, with explicit natural-language booking requests routed
to it even when providers are unavailable. Signed-in chat can carry a minimal,
expiring, server-verified role/subscription snapshot; it is context only and never
authorizes private reads or changes. See the account-context lifecycle in
`SUPPORT_CHAT.md`.

Three general explanations now cover the app's purpose, booking/attendance and
user roles. AI can combine their facts for new wording and useful conceptual
answers, while exact FAQ examples work during provider outages. It can ask one
useful clarification without forcing a role/type menu. Unsupported facts still
require expanding reviewed knowledge. Source references and output checks bound
generation; transcript evaluations remain necessary for factual faithfulness.

### Remaining release work (in order)

- Expand reviewed coverage beyond the five owner guides and customer booking: attendee RSVP,
  operator setup and the common failure/recovery paths. Add realistic transcript
  evaluations for ambiguous, unrelated and unsupported questions.
- Give support staff practical pause/resume and handoff controls in their Crisp
  workflow, with confirmed ownership and no promise of an unavailable agent.
  Add useful decision/failure visibility without retaining raw visitor messages.
- Add reviewed answer languages and labels from published UI resources; validate
  stop/human intent and guide quality for each supported answer language.
- Prove native behavior and match knowledge to the deployed app release rather
  than assuming every installed app has the newest screens.
- Deploy the schema and backend to permanent HTTPS hosting, configure secret
  storage/logging and rollback, and review real outcomes as coverage expands.
  Remove the temporary local hook/tunnel.

1. **Knowledge foundation (current slice):** seed source-backed navigation and
   multi-page workflows; generate a backend-contained bundle; provide retrieval
   and safe locale/entity link construction; enforce working-tree, staged, and CI
   freshness checks. No new service, database, model call, or external messages.
2. **Workflow evidence:** browser checks for guide paths and important outcomes;
   native checks for platform-specific instructions; expand support coverage and
   add negative/ambiguous transcript evaluations. Support approves launch copy.
3. **Crisp transport and ownership:** verify workspace scopes and event semantics;
   use website-tier credentials and secret-protected Website Hooks as requested;
   authenticate and durably accept events before
   acknowledging them. Prove self-identification, human queue transfer, ownership,
   restarts, duplicates, missed events, uncertain sends, and emergency shutdown.
4. **Grounded answer pipeline:** use retrieved approved guides and existing AI
   infrastructure with an overall time/cost budget. Validate evidence and links;
   do not let the model choose permissions. Keep private reads/actions disabled.
5. **Shadow then limited release:** support reviews proposed replies before any
   visitor sends. Expand only after useful outcomes and critical failure tests
   pass. Compare native Crisp Hugo against this contract before duplicating its
   capabilities. Never let Hugo and a custom bot independently own the same chat.

First guides cover creating an event or booking, finding its management page,
publishing an attendance page, changing reminders, and sending an event update.
Legacy walk-in queues are not offered by the current creation wizard. Saving a
page draft does not publish it; previewing an update does not send it; queueing
an email does not prove delivery. These distinctions are regression requirements.
