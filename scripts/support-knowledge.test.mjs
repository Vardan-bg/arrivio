import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  checkKnowledge,
  prepareKnowledge,
  readRepository,
  reviewKnowledge,
  routePath,
} from './support-knowledge.mjs';

const CATALOG = 'support/knowledge/guides.json';
const REVIEWS = 'support/knowledge/reviews.json';
const BUNDLE = 'backend/src/shared/support-knowledge.generated.json';
const ROUTE = 'src/app/[locale]/(app)/owner/index.tsx';
const put = (files, path, value) =>
  files.set(path, Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
const get = (files, path) => JSON.parse(files.get(path).toString());

function fixture() {
  const files = new Map();
  put(files, ROUTE, 'export default function Owner() { return null; }\n');
  put(files, 'src/i18n/locales/en.json', { common: { save: 'Save' } });
  put(files, 'src/lib/shared.ts', 'export const version = 1;\n');
  put(files, CATALOG, {
    schemaVersion: 1,
    guides: [
      {
        id: 'save-settings',
        status: 'approved',
        title: 'Save settings',
        summary: 'Change your settings.',
        keywords: ['settings'],
        roles: ['owner'],
        modes: [],
        platforms: ['web', 'ios', 'android'],
        prerequisites: ['Sign in as the owner.'],
        sources: [ROUTE],
        steps: [
          { text: 'Open the dashboard.', route: ROUTE },
          { text: 'Choose {label:common.save}.' },
        ],
        outcome: 'Settings are saved.',
        cautions: [],
        related: [],
      },
    ],
  });
  return files;
}

function approve(files) {
  for (const guide of get(files, CATALOG).guides) {
    put(
      files,
      REVIEWS,
      reviewKnowledge(files, {
        guideId: guide.id,
        note: 'Checked the actual source and guide behavior.',
      }),
    );
  }
  put(
    files,
    REVIEWS,
    reviewKnowledge(files, {
      product: true,
      note: 'Reviewed product changes against all supported guides.',
    }),
  );
  put(files, BUNDLE, prepareKnowledge(files).bundle);
  return files;
}

test('compiles ordered, label-bound workflow steps from existing routes', () => {
  const result = checkKnowledge(approve(fixture()));
  assert.deepEqual(result.errors, []);
  assert.equal(result.bundle.guides[0].steps[0].path, '/[locale]/owner');
  assert.equal(result.bundle.guides[0].steps[1].text, 'Choose Save.');
  assert.equal(result.bundle.guides[0].locale, 'en');
  assert.equal(result.bundle.sourceRevision.length, 64);
});
test('explanations share the evidence and review gate, and cannot silently become stale', () => {
  const files = fixture();
  const catalog = get(files, CATALOG);
  catalog.guides.push({
    ...structuredClone(catalog.guides[0]),
    id: 'app-overview',
    kind: 'explanation',
    questions: ['What is this app about?'],
    prerequisites: [],
    steps: [{ text: 'This app helps visitors book a visit.' }],
    related: [],
  });
  put(files, CATALOG, catalog);
  approve(files);
  const explanation = checkKnowledge(files).bundle.guides.find(
    (item) => item.id === 'app-overview',
  );
  assert.equal(explanation.kind, 'explanation');
  assert.deepEqual(explanation.questions, ['What is this app about?']);
  assert.deepEqual(checkKnowledge(files).errors, []);
  catalog.guides[1].questions.push('What can I do here?');
  put(files, CATALOG, catalog);
  assert.match(checkKnowledge(files).errors.join('\n'), /guide: app-overview/);
  delete catalog.guides[1].questions;
  put(files, CATALOG, catalog);
  assert.throws(() => prepareKnowledge(files), /questions/);
});

test('AI-bound knowledge rejects internal content without echoing it', () => {
  const cases = [
    ['summary', 'Read https://example.com/help', /external URL/],
    ['summary', 'Email help@example.com', /email address/],
    ['summary', 'Connect to 10.0.0.7', /IP address/],
    ['summary', 'Connect to ::1', /IP address/],
    ['summary', 'See backend/src/lib/example.ts', /repository path/],
    ['summary', 'Set EMAIL_FROM before sending', /environment variable name/],
    ['summary', 'Delivered by Resend', /internal provider name/],
    ['summary', 'Use sb_secret_abcdefghijklmnop', /credential/],
    ['title', 'Read https://example.com', /external URL/],
    ['steps', 'Open https://example.com', /external URL/],
    ['cautions', 'Never use 192.168.1.5', /IP address/],
  ];
  for (const [field, text, pattern] of cases) {
    const files = fixture();
    const catalog = get(files, CATALOG);
    if (field === 'steps') catalog.guides[0].steps[0].text = text;
    else if (field === 'cautions') catalog.guides[0].cautions = [text];
    else catalog.guides[0][field] = text;
    put(files, CATALOG, catalog);
    assert.throws(() => prepareKnowledge(files), pattern);
  }

  const questions = fixture();
  const explanation = get(questions, CATALOG);
  explanation.guides[0].kind = 'explanation';
  explanation.guides[0].prerequisites = [];
  explanation.guides[0].questions = ['Is it hosted on Supabase?'];
  put(questions, CATALOG, explanation);
  assert.throws(() => prepareKnowledge(questions), /internal provider name/);

  const echoing = fixture();
  const secret = get(echoing, CATALOG);
  secret.guides[0].summary = 'Use sk_live_abcdefghijklmnop to send.';
  put(echoing, CATALOG, secret);
  assert.throws(
    () => prepareKnowledge(echoing),
    (error) => /credential/.test(error.message) && !/sk_live/.test(error.message),
  );
});

test('AI-bound knowledge allows the public origin, protocol acronyms and visible vendors', () => {
  const files = fixture();
  const catalog = get(files, CATALOG);
  catalog.guides[0].summary =
    'Read https://attnd.io/help or https://support.attnd.io. HMAC-SHA256 over HTTPS is explained in the Crisp and Ameria guidance.';
  put(files, CATALOG, catalog);
  assert.doesNotThrow(() => prepareKnowledge(files));
  const result = prepareKnowledge(files);
  assert.equal(result.bundle.guides.length, 1);
});

test('finds route facts without exposing layouts or treating index as a page segment', () => {
  assert.equal(
    routePath('src/app/[locale]/(app)/owner/queues/[id]/manage.tsx'),
    '/[locale]/owner/queues/[id]/manage',
  );
  assert.equal(routePath('src/app/[locale]/index.web.tsx'), '/[locale]');
  assert.equal(routePath('src/app/index.tsx'), '/');
  assert.equal(routePath('src/app/[locale]/_layout.tsx'), null);
  assert.equal(routePath('src/app/+not-found.tsx'), null);
});

test('code changes invalidate guide evidence and the overall product review', () => {
  const files = approve(fixture());
  put(files, ROUTE, 'export default function Owner() { return "Changed UI"; }');
  assert.match(checkKnowledge(files).errors.join('\n'), /guide: save-settings/);
  assert.match(checkKnowledge(files).errors.join('\n'), /Product knowledge-impact/);
});

test('guide copy changes cannot inherit an earlier review', () => {
  const files = approve(fixture());
  const catalog = get(files, CATALOG);
  catalog.guides[0].steps[1].text = 'A new instruction.';
  put(files, CATALOG, catalog);
  assert.match(checkKnowledge(files).errors.join('\n'), /guide: save-settings/);
});

test('unmapped shared changes still require an explicit product impact review', () => {
  const files = approve(fixture());
  put(files, 'src/lib/shared.ts', 'export const version = 2;');
  const errors = checkKnowledge(files).errors.join('\n');
  assert.match(errors, /Product knowledge-impact/);
  assert.doesNotMatch(errors, /guide: save-settings/);
});

test('new and deleted product files invalidate the product snapshot', () => {
  const files = approve(fixture());
  put(files, 'backend/src/new-policy.ts', 'export const enabled = false;');
  assert.match(checkKnowledge(files).errors.join('\n'), /Product knowledge-impact/);
  files.delete('backend/src/new-policy.ts');
  files.delete('src/lib/shared.ts');
  assert.match(checkKnowledge(files).errors.join('\n'), /Product knowledge-impact/);
});

test('Supabase auth/storage configuration, local extras and Edge Functions require impact review', () => {
  for (const path of [
    'supabase/config.toml',
    'supabase/local/extras.sql',
    'supabase/functions/new-function/index.ts',
  ]) {
    const files = approve(fixture());
    put(files, path, 'changed product behavior');
    assert.match(checkKnowledge(files).errors.join('\n'), /Product knowledge-impact/);
  }
});

test('UI label changes invalidate affected guides without rewriting label text manually', () => {
  const files = approve(fixture());
  put(files, 'src/i18n/locales/en.json', { common: { save: 'Save changes' } });
  const result = checkKnowledge(files);
  assert.equal(result.bundle.guides[0].steps[1].text, 'Choose Save changes.');
  assert.match(result.errors.join('\n'), /guide: save-settings/);
});

test('missing labels, missing route files and uncited route evidence fail closed', () => {
  const files = fixture();
  put(files, 'src/i18n/locales/en.json', {});
  assert.throws(() => prepareKnowledge(files), /UI label common.save/);
  put(files, 'src/i18n/locales/en.json', { common: { save: 'Save' } });
  files.delete(ROUTE);
  assert.throws(() => prepareKnowledge(files), /Missing or unsafe source/);
  put(files, ROUTE, 'export default function Owner() {}');
  const catalog = get(files, CATALOG);
  catalog.guides[0].sources = ['src/lib/shared.ts'];
  put(files, CATALOG, catalog);
  assert.throws(() => prepareKnowledge(files), /Missing route or route evidence/);
});

test('source traversal and unrelated files cannot become bot evidence', () => {
  const files = fixture();
  const catalog = get(files, CATALOG);
  catalog.guides[0].sources.push('../.env');
  put(files, CATALOG, catalog);
  assert.throws(() => prepareKnowledge(files), /unsafe source/);
});

test('draft guides and links to drafts stay outside the bot bundle', () => {
  const files = fixture();
  const catalog = get(files, CATALOG);
  catalog.guides.push({
    ...structuredClone(catalog.guides[0]),
    id: 'draft-guide',
    status: 'draft',
  });
  catalog.guides[0].related = ['draft-guide'];
  put(files, CATALOG, catalog);
  const bundle = prepareKnowledge(files).bundle;
  assert.equal(bundle.guides.length, 1);
  assert.deepEqual(bundle.guides[0].related, []);
});

test('duplicate IDs and invalid role, mode or platform declarations are rejected', () => {
  for (const field of ['roles', 'modes', 'platforms']) {
    const files = fixture();
    const catalog = get(files, CATALOG);
    catalog.guides[0][field] = ['unknown'];
    put(files, CATALOG, catalog);
    assert.throws(() => prepareKnowledge(files), /Invalid/);
  }
  const files = fixture();
  const catalog = get(files, CATALOG);
  catalog.guides.push(catalog.guides[0]);
  put(files, CATALOG, catalog);
  assert.throws(() => prepareKnowledge(files), /duplicate guide id/);
});

test('a product review cannot bless stale guide reviews', () => {
  assert.throws(
    () => reviewKnowledge(fixture(), { product: true, note: 'All of the product was reviewed.' }),
    /affected guides first/,
  );
  assert.throws(
    () => reviewKnowledge(fixture(), { guideId: 'save-settings', note: 'ok' }),
    /15 characters/,
  );
});

test('checking never changes review records, including on failure', () => {
  const files = approve(fixture());
  const before = files.get(REVIEWS).toString();
  put(files, ROUTE, 'changed');
  checkKnowledge(files);
  assert.equal(files.get(REVIEWS).toString(), before);
});

test('an old or tampered generated bundle cannot pass with current reviews', () => {
  const files = approve(fixture());
  const bundle = get(files, BUNDLE);
  bundle.guides[0].steps[0].text = 'Invented advice';
  put(files, BUNDLE, bundle);
  assert.match(checkKnowledge(files).errors.join('\n'), /bundle is missing or outdated/);
});

test('line endings and map iteration order do not cause platform-specific revisions', () => {
  const first = fixture();
  const second = new Map([...first].reverse());
  put(second, ROUTE, first.get(ROUTE).toString().replaceAll('\n', '\r\n'));
  assert.deepEqual(prepareKnowledge(first), prepareKnowledge(second));
});

test('normalizes PowerShell and extensionless text while keeping binary bytes intact', () => {
  const first = fixture();
  put(first, 'scripts/start.ps1', 'Write-Output hello\n');
  put(first, 'public/.well-known/apple-app-site-association', '{\n}\n');
  const second = new Map(first);
  put(second, 'scripts/start.ps1', 'Write-Output hello\r\n');
  put(second, 'public/.well-known/apple-app-site-association', '{\r\n}\r\n');
  assert.deepEqual(prepareKnowledge(first), prepareKnowledge(second));
  first.set('public/image.bin', Buffer.from([0, 13, 10, 255]));
  second.set('public/image.bin', Buffer.from([0, 10, 255]));
  assert.notEqual(
    prepareKnowledge(first).bundle.sourceRevision,
    prepareKnowledge(second).bundle.sourceRevision,
  );
});

test('test-only changes do not require a product-impact review', () => {
  const files = approve(fixture());
  put(files, 'src/__tests__/something.test.ts', 'test changes');
  put(files, 'scripts/support-knowledge.test.mjs', 'test changes');
  put(files, 'scripts/tests/local-supabase.test.ps1', 'PowerShell test changes');
  assert.deepEqual(checkKnowledge(files).errors, []);
});

test('the staged check uses indexed code, reviews and bundle instead of unstaged repairs', (t) => {
  const fixtureEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  const fixtureGit = (args) => execFileSync('git', args, { env: fixtureEnv });
  const scratch = join(process.cwd(), '.tmp');
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, 'support-knowledge-test-'));
  t.after(() => {
    assert.equal(dirname(root), scratch);
    rmSync(root, { recursive: true, force: true });
  });
  const files = approve(fixture());
  function write(filesToWrite) {
    for (const [path, content] of filesToWrite) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  }
  write(files);
  fixtureGit(['init', '--quiet', root]);
  fixtureGit(['-C', root, '-c', 'core.autocrlf=false', 'add', '.']);
  assert.deepEqual(checkKnowledge(readRepository(root, true)).errors, []);
  put(files, ROUTE, 'export default function ChangedPage() {}');
  write(new Map([[ROUTE, files.get(ROUTE)]]));
  fixtureGit(['-C', root, '-c', 'core.autocrlf=false', 'add', ROUTE]);
  approve(files);
  write(files);
  assert.deepEqual(checkKnowledge(readRepository(root)).errors, []);
  assert.match(
    checkKnowledge(readRepository(root, true)).errors.join('\n'),
    /guide: save-settings/,
  );
  fixtureGit(['-C', root, '-c', 'core.autocrlf=false', 'add', '.']);
  assert.deepEqual(checkKnowledge(readRepository(root, true)).errors, []);
});
