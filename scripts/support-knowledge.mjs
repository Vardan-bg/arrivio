import { createHash } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CATALOG = 'support/knowledge/guides.json';
const REVIEWS = 'support/knowledge/reviews.json';
const BUNDLE = 'backend/src/shared/support-knowledge.generated.json';
const LABELS = 'src/i18n/locales/en.json';
const ROOTS = [
  'src',
  'backend/src',
  'supabase/migrations',
  'supabase/functions',
  'supabase/local',
  'public',
  'scripts',
];
const CONFIGS = [
  'package.json',
  'package-lock.json',
  'backend/package.json',
  'backend/pnpm-lock.yaml',
  'app.json',
  'app.config.js',
  'eas.json',
  'babel.config.js',
  'metro.config.js',
  'tailwind.config.js',
  'tsconfig.json',
  'backend/tsconfig.json',
  'backend/Dockerfile',
  'supabase/config.toml',
];
const ROLES = ['user', 'owner', 'operator', 'admin'];
const MODES = ['booking', 'attendance', 'queue'];
const PLATFORMS = ['web', 'ios', 'android'];
const sorted = (values) => [...values].sort();
const canonical = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(sorted(Object.keys(item)).map((key) => [key, item[key]]))
      : item,
  );
const hash = (value) => createHash('sha256').update(value).digest('hex');
// Include PowerShell and extensionless text without changing binary asset bytes.
const sourceHash = (bytes) =>
  hash(
    isUtf8(bytes) && !bytes.includes(0) ? bytes.toString('utf8').replace(/\r\n?/g, '\n') : bytes,
  );

function git(root, args, input) {
  const env = { ...process.env };
  // Hooks export repository-local Git paths. Preserve the real commit's index,
  // but do not let those paths redirect reads of independent fixture repositories.
  if (resolve(root) !== resolve(process.cwd())) {
    for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  }
  const result = spawnSync('git', ['-C', root, ...args], {
    input,
    env,
    maxBuffer: 128 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(`Cannot read Git index: ${result.stderr.toString().trim()}`);
  return result.stdout;
}

/** Read the index itself: partially staged code/content must not pass using working-tree fixes. */
export function readRepository(root, staged = false) {
  if (staged) {
    const entries = git(root, ['ls-files', '--stage', '-z'])
      .toString('utf8')
      .split('\0')
      .filter(Boolean);
    const objects = entries
      .map((entry) => {
        const match = /^(\d+) ([a-f0-9]+) (\d)\t(.+)$/.exec(entry);
        if (!match || match[3] !== '0')
          throw new Error('Resolve index conflicts before checking knowledge');
        if (match[1] === '120000')
          throw new Error('Symbolic source paths are not supported in the index');
        return { oid: match[2], path: match[4] };
      })
      .filter(({ path }) => watched(path) || [CATALOG, REVIEWS, BUNDLE, LABELS].includes(path));
    const output = git(
      root,
      ['cat-file', '--batch'],
      `${objects.map(({ oid }) => oid).join('\n')}\n`,
    );
    const files = new Map();
    let offset = 0;
    for (const object of objects) {
      const end = output.indexOf(10, offset);
      const header = output.subarray(offset, end).toString('utf8');
      const match = /^[a-f0-9]+ blob (\d+)$/.exec(header);
      if (!match) throw new Error(`Cannot read indexed source: ${object.path}`);
      const length = Number(match[1]);
      files.set(object.path, output.subarray(end + 1, end + 1 + length));
      offset = end + 1 + length + 1;
    }
    return files;
  }
  const files = new Map();
  function walk(directory) {
    if (!existsSync(join(root, directory))) return;
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isSymbolicLink())
        throw new Error(`Symbolic source paths are not supported: ${path}`);
      if (entry.isDirectory()) {
        if (!['node_modules', 'tests', '__tests__', '__snapshots__', '.tmp'].includes(entry.name))
          walk(path);
      } else if (watched(path)) files.set(path, readFileSync(join(root, path)));
    }
  }
  ROOTS.forEach(walk);
  for (const path of [...CONFIGS, CATALOG, REVIEWS, BUNDLE]) {
    if (existsSync(join(root, path))) files.set(path, readFileSync(join(root, path)));
  }
  return files;
}

function watched(path) {
  if (
    path === BUNDLE ||
    /(?:^|\/)(?:tests|__tests__|__snapshots__|node_modules|\.tmp)(?:\/|$)|\.(?:test|spec)\.[^/]+$/.test(
      path,
    )
  )
    return false;
  return CONFIGS.includes(path) || ROOTS.some((root) => path.startsWith(`${root}/`));
}

function json(files, path) {
  if (!files.has(path)) throw new Error(`Missing ${path}`);
  return JSON.parse(files.get(path).toString('utf8'));
}

function requireText(value, description) {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${description} must be nonempty text`);
}

function stringList(value, description, allowed, nonempty = true) {
  if (
    !Array.isArray(value) ||
    (nonempty && !value.length) ||
    value.some((item) => typeof item !== 'string' || !item.trim()) ||
    new Set(value).size !== value.length
  ) {
    throw new Error(`${description} must be a ${nonempty ? 'nonempty ' : ''}unique text list`);
  }
  if (allowed && value.some((item) => !allowed.includes(item)))
    throw new Error(`Invalid ${description}`);
}

export function routePath(source) {
  if (!/^src\/app\/.+\.[jt]sx?$/.test(source)) return null;
  const parts = source
    .slice('src/app/'.length)
    .replace(/\.[jt]sx?$/, '')
    .replace(/\.(?:web|native|ios|android)$/, '')
    .split('/');
  if (parts.at(-1).startsWith('_') || parts.at(-1).startsWith('+')) return null;
  return `/${parts
    .filter((part) => !/^\(.+\)$/.test(part))
    .filter((part, index, all) => !(part === 'index' && index === all.length - 1))
    .join('/')}`;
}

export function prepareKnowledge(files) {
  const catalog = json(files, CATALOG);
  if (catalog.schemaVersion !== 1 || !Array.isArray(catalog.guides) || !catalog.guides.length)
    throw new Error('Invalid knowledge catalog');
  const labels = json(files, LABELS);
  const routes = new Map(
    sorted(files.keys())
      .map((path) => [path, routePath(path)])
      .filter(([, path]) => path),
  );
  const ids = new Set();
  const revisions = {};
  const guides = [];
  for (const guide of catalog.guides) {
    if (!/^[a-z][a-z0-9-]+$/.test(guide.id) || ids.has(guide.id))
      throw new Error(`Invalid or duplicate guide id: ${guide.id}`);
    ids.add(guide.id);
    if (!['draft', 'approved'].includes(guide.status))
      throw new Error(`Invalid status: ${guide.id}`);
    if (guide.kind !== undefined && guide.kind !== 'explanation')
      throw new Error(`Invalid knowledge kind: ${guide.id}`);
    if (guide.kind === 'explanation') stringList(guide.questions, `${guide.id}.questions`);
    for (const field of ['title', 'summary', 'outcome'])
      requireText(guide[field], `${guide.id}.${field}`);
    for (const field of ['keywords', 'prerequisites', 'sources'])
      stringList(
        guide[field],
        `${guide.id}.${field}`,
        null,
        !(guide.kind === 'explanation' && field === 'prerequisites'),
      );
    for (const field of ['cautions', 'related'])
      stringList(guide[field], `${guide.id}.${field}`, null, false);
    stringList(guide.roles, `${guide.id}.roles`, ROLES);
    stringList(guide.modes, `${guide.id}.modes`, MODES, false);
    stringList(guide.platforms, `${guide.id}.platforms`, PLATFORMS);
    const sources = {};
    for (const path of guide.sources) {
      if (!watched(path) || !files.has(path) || path.includes('..') || path.includes('\\'))
        throw new Error(`Missing or unsafe source ${path} for ${guide.id}`);
      sources[path] = sourceHash(files.get(path));
    }
    const boundLabels = {};
    const bind = (text) => {
      requireText(text, `${guide.id} instruction`);
      return text.replace(/\{label:([\w.]+)\}/g, (_token, key) => {
        const value = key.split('.').reduce((node, part) => node?.[part], labels);
        requireText(value, `UI label ${key}`);
        boundLabels[key] = value;
        return value;
      });
    };
    if (!Array.isArray(guide.steps) || !guide.steps.length)
      throw new Error(`Missing steps: ${guide.id}`);
    const steps = guide.steps.map((step) => {
      const text = bind(step.text);
      if (step.route === undefined) return { text };
      if (!guide.sources.includes(step.route) || !routes.has(step.route))
        throw new Error(`Missing route or route evidence: ${step.route}`);
      if (/\[\[|\[\.\.\./.test(routes.get(step.route)))
        throw new Error(`Catch-all guide routes need an explicit resolver: ${step.route}`);
      return { text, path: routes.get(step.route) };
    });
    const compiled = {
      id: guide.id,
      ...(guide.kind === 'explanation' ? { kind: guide.kind, questions: guide.questions } : {}),
      title: guide.title,
      summary: guide.summary,
      locale: 'en',
      keywords: guide.keywords,
      roles: guide.roles,
      modes: guide.modes,
      platforms: guide.platforms,
      prerequisites: guide.prerequisites.map(bind),
      steps,
      outcome: bind(guide.outcome),
      cautions: guide.cautions.map(bind),
      related: guide.related,
      labels: boundLabels,
      evidence: sorted(Object.keys(sources)),
    };
    revisions[guide.id] = hash(canonical({ guide, sources, compiled }));
    if (guide.status === 'approved') guides.push(compiled);
  }
  for (const guide of catalog.guides) {
    if (guide.related.some((id) => !ids.has(id) || id === guide.id))
      throw new Error(`Invalid related guide in ${guide.id}`);
  }
  const approvedIds = new Set(guides.map(({ id }) => id));
  guides.forEach((guide) => {
    guide.related = guide.related.filter((id) => approvedIds.has(id));
  });
  const sourceRevision = hash(
    canonical(
      sorted(files.keys())
        .filter(watched)
        .map((path) => [path, sourceHash(files.get(path))]),
    ),
  );
  const bundle = {
    schemaVersion: 1,
    sourceRevision,
    contentRevision: hash(canonical(guides)),
    coverage: { approvedGuides: guides.length, discoveredPages: routes.size },
    guides,
  };
  return { bundle, revisions };
}

export function validateReviews(files, prepared = prepareKnowledge(files)) {
  const reviews = json(files, REVIEWS);
  const errors = [];
  if (reviews.schemaVersion !== 1) errors.push('Invalid review schema');
  for (const guide of prepared.bundle.guides) {
    const review = reviews.guides?.[guide.id];
    if (review?.revision !== prepared.revisions[guide.id] || !review.note?.trim())
      errors.push(`Review required for guide: ${guide.id}`);
  }
  if (
    reviews.product?.revision !== prepared.bundle.sourceRevision ||
    !reviews.product?.note?.trim()
  )
    errors.push(
      'Product knowledge-impact review required (including changes outside guide dependencies)',
    );
  return errors;
}

export function checkKnowledge(files) {
  const prepared = prepareKnowledge(files);
  const errors = validateReviews(files, prepared);
  if (!files.has(BUNDLE) || canonical(json(files, BUNDLE)) !== canonical(prepared.bundle))
    errors.push('Knowledge bundle is missing or outdated; build after review');
  return { ...prepared, errors };
}

export function reviewKnowledge(files, { guideId, product = false, note }) {
  requireText(note, 'Review note');
  if (note.trim().length < 15) throw new Error('Explain the review in at least 15 characters');
  if (Boolean(guideId) === product) throw new Error('Review exactly one guide OR the product');
  const prepared = prepareKnowledge(files);
  const reviews = files.has(REVIEWS) ? json(files, REVIEWS) : { schemaVersion: 1, guides: {} };
  if (guideId) {
    if (!Object.hasOwn(prepared.revisions, guideId)) throw new Error(`Unknown guide: ${guideId}`);
    reviews.guides[guideId] = { revision: prepared.revisions[guideId], note: note.trim() };
  } else {
    const pending = prepared.bundle.guides.filter(
      ({ id }) => reviews.guides[id]?.revision !== prepared.revisions[id],
    );
    if (pending.length)
      throw new Error(`Review affected guides first: ${pending.map(({ id }) => id).join(', ')}`);
    reviews.product = { revision: prepared.bundle.sourceRevision, note: note.trim() };
  }
  return reviews;
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const [command = 'check', ...args] = process.argv.slice(2);
  const files = readRepository(root, args.includes('--staged'));
  if (command === 'review') {
    const note = args.find((arg) => arg.startsWith('--note='))?.slice(7);
    const guideId = args.find((arg) => arg.startsWith('--guide='))?.slice(8);
    if (args.includes('--staged'))
      throw new Error('Review working sources, then stage the review and bundle');
    const reviews = reviewKnowledge(files, { guideId, product: args.includes('--product'), note });
    writeFileSync(join(root, REVIEWS), `${JSON.stringify(reviews, null, 2)}\n`);
    console.log(`Recorded ${guideId ?? 'product'} review. Rebuild after all reviews are current.`);
    return;
  }
  if (command === 'build') {
    if (args.includes('--staged'))
      throw new Error('Build from the working tree, then stage the bundle');
    const prepared = prepareKnowledge(files);
    const errors = validateReviews(files, prepared);
    if (errors.length) throw new Error(errors.join('\n'));
    writeFileSync(join(root, BUNDLE), `${JSON.stringify(prepared.bundle, null, 2)}\n`);
    console.log(`Built ${prepared.bundle.guides.length} approved support guides.`);
    return;
  }
  if (command !== 'check')
    throw new Error(
      'Use check [--staged], build, or review (--guide=ID | --product) --note="reason"',
    );
  const result = checkKnowledge(files);
  if (result.errors.length) throw new Error(result.errors.join('\n'));
  console.log(
    `Support knowledge current: ${result.bundle.guides.length} guides, ${result.bundle.coverage.discoveredPages} discovered pages, revision ${result.bundle.sourceRevision.slice(0, 12)}.`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Knowledge check failed');
    process.exitCode = 1;
  }
}
