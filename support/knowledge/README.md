# Product knowledge for support

Source: `guides.json`. Review records: `reviews.json`. Generated runtime bundle:
`backend/src/shared/support-knowledge.generated.json`. Broader plan:
[`docs/SUPPORT_BOTS_PLAN.md`](../../docs/SUPPORT_BOTS_PLAN.md).

The catalog combines procedural workflows with general product explanations.
The live Crisp bot uses these reviewed entries; multilingual evaluation,
release selection and native-device workflow evidence remain separate work.

## Changing the product

1. Change the code and run `npm run knowledge:check`. Any product source change
   requires an overall knowledge-impact review; directly affected guides also
   become stale. Check the diff for indirect effects on other guides.
2. Update affected guide steps, prerequisites, cautions, or source references.
   Existing paths derive URLs; `{label:some.i18n.key}` derives English UI labels.
   Do not write literal guessed URLs. Cite behavior owners, not just route files.
3. Review each affected guide against the implemented behavior:

   ```sh
   npm run knowledge:review -- --guide=publish-attendance-page --note="Verified preview, draft save and explicit publish against the editor and backend."
   ```

4. Review the overall change, including behavior outside cited dependencies:

   ```sh
   npm run knowledge:review -- --product --note="Reviewed the diff; only the page editor guide changes, other workflows are unaffected."
   ```

   A no-impact review is appropriate for refactors that preserve user behavior;
   give the actual reason. There is no automatic approve-all command.

5. Run `npm run knowledge:build`, `npm run knowledge:check`, and the relevant
   regression checks. Stage the code, guides, review records and generated bundle
   together. Pre-commit also validates the actual staged files.

`npm run check`, the root web/backend build commands and the dedicated CI job
enforce freshness. Run the root check before a backend-only Docker build: Docker
intentionally receives only `backend/` and cannot inspect the client sources.
Configure the CI job as required in branch protection when enabling repository
enforcement. Nothing in this task changes remote branch settings.

## Adding knowledge

Use a stable ID and `draft` status during authoring. Include search keywords,
supported roles/modes/platforms, prerequisites, ordered steps, expected outcome,
cautions, source paths and related guide IDs. An empty `modes` list means the task
does not depend on a particular mode; it does not assert every feature supports
every mode. Drafts and links to drafts are excluded from the generated bundle.

Each step can cite a route file. Dynamic path parameters require actual IDs at
retrieval time; missing IDs leave the manual instruction available with no link.
Roles are relevance hints, never account verification. Initial retrieval is
English keyword matching; the configured AI also recognizes natural questions.
The `locale` on a rendered guide remains `en` even if its link uses `/hy` or `/es`.

For general product knowledge, use `kind: "explanation"`. Its `steps[].text`
contains factual paragraphs, not a sequence of actions. No prerequisite role is
needed to explain the app. Include `questions` with representative FAQ examples
for the offline fallback. They are examples, not an allowlist: AI can combine and
rephrase the explanation paragraphs to answer new wording and use cases. Do not
add a separate canned answer for every variation of the same question.

Explanations use the same source hashes, draft exclusion, explicit `--guide=ID`
review and product-impact check as workflows. Unknown facts belong in a new or
updated reviewed entry; they must not come from model training knowledge. A valid
source ID does not mechanically prove that every generated paraphrase is faithful:
maintain transcript evaluations for useful answers, unsupported claims and clear
limitations as coverage grows.

## Internal-content guard

`knowledge:check`, `knowledge:build`, `knowledge:review` and the staged
pre-commit check run every AI-bound field through a fail-closed scan before the
bundle is written. The scan covers `title`, `summary`, `keywords`,
`prerequisites`, `steps`, `outcome`, `cautions` and explanation `questions`
after UI-label binding. It rejects:

- URLs other than `https://attnd.io` and its `*.attnd.io` subdomains;
- email addresses and IPv4/IPv6 literals;
- repository paths such as `backend/…`, `src/…`, `supabase/…` and `scripts/…`;
- environment-variable names (for example `EMAIL_FROM`) and credential-shaped
  tokens (`sk_live_…`, `sb_secret_…`, JWTs);
- backend-only provider/runtime names: Resend, Supabase, PostgREST, GoTrue,
  Pino, Docker and service role.

Product-visible partners are intentional exceptions: Crisp (support chat) and
Ameria (payments) appear in approved owner/admin copy and are not internal
infrastructure. Errors name the guide, field and finding category but never
repeat the matched value, so a rejected secret cannot leak through logs.

`sources` and the generated `evidence` list are internal metadata. They stay in
the backend bundle for review traceability and are never included in provider
prompts, `supportBotInfo`, or Crisp replies.

Source and guide hashes detect unreviewed changes, not semantic correctness.
Tests and documents do not affect the product hash; source, config, migrations,
public assets, and dependency changes do. Deleted routes, missing labels, stale
reviews and an out-of-date generated bundle block the check. Windows/Linux text
line endings produce the same revision.
