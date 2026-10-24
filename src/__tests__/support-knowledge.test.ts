import {
  findSupportGuides,
  getSupportGuide,
  supportKnowledgeVersion,
} from '../../backend/src/lib/support-knowledge';

const owner = { role: 'owner' as const, locale: 'en', mode: 'attendance' as const };

it('retrieves a supported task while keeping unrelated questions unanswered', () => {
  expect(findSupportGuides('change reminders', owner)[0].id).toBe('change-attendance-reminders');
  expect(findSupportGuides('quantum mechanics', owner)).toEqual([]);
  expect(findSupportGuides('', owner)).toEqual([]);
  expect(findSupportGuides('x'.repeat(4001), owner)).toEqual([]);
});

it('excludes attendance tools for booking mode and owner instructions for attendees', () => {
  expect(getSupportGuide('publish-attendance-page', { ...owner, mode: 'booking' }).status).toBe(
    'not_supported',
  );
  expect(getSupportGuide('send-attendance-update', { ...owner, role: 'user' }).status).toBe(
    'not_supported',
  );
  expect(findSupportGuides('reminders', { ...owner, mode: 'booking' })).toEqual([]);
  expect(getSupportGuide('unknown-guide', owner).status).toBe('not_supported');
});

it('asks for missing role/mode/locale context instead of silently assuming it', () => {
  expect(getSupportGuide('publish-attendance-page')).toEqual({
    status: 'needs_context',
    fields: ['role', 'mode', 'locale'],
  });
});

it('constructs locale-prefixed links only from existing route templates and supplied IDs', () => {
  const result = getSupportGuide('publish-attendance-page', {
    ...owner,
    locale: 'hy',
    parameters: { id: 'my event/?' },
  });
  expect(result.status).toBe('ready');
  if (result.status !== 'ready') throw new Error('Expected supported guide');
  expect(result.guide.steps[0].href).toBe('/hy/owner/queues/my%20event%2F%3F/manage');
  expect(result.guide.steps[1].href).toBe('/hy/owner/queues/my%20event%2F%3F/page');
  expect(result.guide.locale).toBe('en'); // URL locale does not claim translated instructions.
});

it('retains manual instructions without fabricating a missing entity ID', () => {
  const result = getSupportGuide('find-management-page', owner);
  if (result.status !== 'ready') throw new Error('Expected supported guide');
  expect(result.guide.steps[0].href).toBe('/en/owner');
  expect(result.guide.steps[1]).toMatchObject({ href: null, missingParameters: ['id'] });
});

it.each(['.', '..', '\u0000', 'x'.repeat(201)])('rejects unsafe entity parameter %p', (id) => {
  const result = getSupportGuide('publish-attendance-page', { ...owner, parameters: { id } });
  if (result.status !== 'ready') throw new Error('Expected supported guide');
  expect(result.guide.steps[0].href).toBeNull();
});

it.each(['../en', 'en?token=secret', 'https://example.test'])(
  'rejects invalid locale %p',
  (locale) => {
    expect(getSupportGuide('find-management-page', { ...owner, locale })).toEqual({
      status: 'needs_context',
      fields: ['locale'],
    });
  },
);

it('preserves the important draft, preview and delivery distinctions in the compiled evidence', () => {
  const page = getSupportGuide('publish-attendance-page', owner);
  const update = getSupportGuide('send-attendance-update', owner);
  if (page.status !== 'ready' || update.status !== 'ready')
    throw new Error('Expected supported guides');
  expect(page.guide.cautions.join(' ')).toMatch(/Saving a draft does not publish/);
  expect(update.guide.cautions.join(' ')).toMatch(/Previewing and testing do not send/);
  expect(update.guide.outcome).toMatch(/queues the update/);
  expect(update.guide.prerequisites.join(' ')).toMatch(/has not started/);
});

it('returns copies and release metadata so callers cannot corrupt shared guidance', () => {
  const first = getSupportGuide('publish-attendance-page', owner);
  if (first.status !== 'ready') throw new Error('Expected supported guide');
  first.guide.cautions.length = 0;
  const second = getSupportGuide('publish-attendance-page', owner);
  if (second.status !== 'ready') throw new Error('Expected supported guide');
  expect(second.guide.cautions.length).toBeGreaterThan(0);
  expect(supportKnowledgeVersion.sourceRevision).toMatch(/^[a-f0-9]{64}$/);
});
