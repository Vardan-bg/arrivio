import {
  createPageBlock,
  defaultAttendancePage,
  movePageBlock,
  normalizeAttendancePage,
  validateAttendancePage,
  PAGE_BLOCK_TYPES,
} from '@/lib/attendance-page';
it.each(['workshop', 'meetup', 'class'] as const)(
  'provides a valid %s layout containing each existing event field once',
  (template) => {
    const page = defaultAttendancePage(template);
    expect(validateAttendancePage(page).ok).toBe(true);
    expect(new Set(page.blocks.map((block) => block.type))).toEqual(new Set(PAGE_BLOCK_TYPES));
  },
);
it('rejects missing/hidden required fields, duplicates, custom content, private bindings and arbitrary code', () => {
  const page = defaultAttendancePage();
  const invalid = [
    { ...page, blocks: page.blocks.filter((block) => block.type !== 'rsvp') },
    {
      ...page,
      blocks: page.blocks.map((block) =>
        block.type === 'title' ? { ...block, hidden: true } : block,
      ),
    },
    { ...page, blocks: page.blocks.map((block, index) => (index === 1 ? page.blocks[0] : block)) },
    { ...page, script: 'alert(1)' },
    {
      ...page,
      blocks: page.blocks.map((block) =>
        block.type === 'title' ? { ...block, bindings: { title: 'guest.email' } } : block,
      ),
    },
    {
      ...page,
      blocks: page.blocks.map((block) =>
        block.type === 'about' ? { ...block, content: { text: 'A second description' } } : block,
      ),
    },
    ...['faq', 'image', 'information'].map((type) => ({
      ...page,
      blocks: page.blocks.map((block, index) => (index === 0 ? { ...block, type } : block)),
    })),
  ];
  for (const value of invalid) expect(validateAttendancePage(value).ok).toBe(false);
});
it('splits legacy cover/title and drops retired custom content while preserving bound fields and layout', () => {
  const legacy = {
    schemaVersion: 1,
    theme: { palette: 'ocean', spacing: 'airy', maxWidth: 1200 },
    blocks: [
      {
        id: 'hero',
        type: 'hero',
        size: 'large',
        width: 'full',
        bindings: { title: 'event.title', image: 'event.cover' },
      },
      {
        id: 'old-details',
        type: 'event-details',
        size: 'normal',
        width: 'half',
        bindings: { when: 'occurrence.timeRange', where: 'event.venue' },
      },
      {
        id: 'custom',
        type: 'faq',
        content: { translations: { en: { items: [{ question: 'Retired?', answer: 'Yes' }] } } },
      },
      { id: 'old-about', type: 'about', size: 'compact', width: 'half', hidden: true },
    ],
  };
  const page = normalizeAttendancePage(legacy)!;
  expect(validateAttendancePage(page).ok).toBe(true);
  expect(page.blocks).toHaveLength(9);
  expect(page.blocks[0]).toMatchObject({ type: 'cover', size: 'large' });
  expect(page.blocks[1].type).toBe('title');
  expect(page.blocks.find((block) => block.type === 'about')).toMatchObject({
    hidden: true,
    size: 'compact',
    width: 'half',
    bindings: { text: 'event.description' },
  });
  expect(JSON.stringify(page)).not.toMatch(/Retired|translations|content/);
  expect(page.theme).toEqual(legacy.theme);
  expect(normalizeAttendancePage(page)).toBe(page);
  expect(normalizeAttendancePage({ schemaVersion: 99 })).toBeNull();
});
it('moves blocks without copying or changing their field sources', () => {
  const page = defaultAttendancePage();
  const about = page.blocks.find((block) => block.type === 'about')!;
  expect(movePageBlock(page, about.id, 0).blocks[0]).toEqual(about);
  expect(createPageBlock('location', 'where').bindings).toEqual({ where: 'event.venue' });
});
it('validates relative sizing, line breaks and a bounded maximum width', () => {
  const page = defaultAttendancePage();
  page.theme.maxWidth = 1440;
  page.blocks[1] = { ...page.blocks[1], width: 'shared', newLine: true, weight: 2 };
  expect(validateAttendancePage(page).ok).toBe(true);
  for (const maxWidth of [0, 639, 1441, 960.5, '1200', null])
    expect(validateAttendancePage({ ...page, theme: { ...page.theme, maxWidth } }).ok).toBe(false);
  for (const changes of [
    { weight: 0 },
    { weight: 13 },
    { weight: 1.2 },
    { weight: '2' },
    { newLine: 'true' },
    { width: 'absolute' },
  ])
    expect(
      validateAttendancePage({
        ...page,
        blocks: page.blocks.map((block, index) => (index === 1 ? { ...block, ...changes } : block)),
      }).ok,
    ).toBe(false);
});
