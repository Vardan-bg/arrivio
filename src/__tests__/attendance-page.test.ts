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
  expect(page.blocks).toHaveLength(10);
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
it('requires one visible FAQ and upgrades old field-only layouts without losing their design', () => {
  const page = defaultAttendancePage();
  const faq = page.blocks.find((block) => block.type === 'discovery-faq')!;
  expect(faq.bindings).toEqual({ answers: 'event.faq' });
  expect(
    validateAttendancePage({
      ...page,
      blocks: page.blocks.map((block) => (block === faq ? { ...block, hidden: true } : block)),
    }).ok,
  ).toBe(false);
  const old = {
    ...page,
    theme: { ...page.theme, maxWidth: 1200 },
    blocks: page.blocks
      .filter((block) => block !== faq)
      .reverse()
      .map((block) => ({
        ...block,
        appearance: { background: false },
      })),
  };
  old.blocks[0].id = 'discovery-faq';
  expect(validateAttendancePage(old).ok).toBe(false);
  const upgraded = normalizeAttendancePage(old)!;
  expect(upgraded.theme).toEqual(old.theme);
  expect(upgraded.blocks.slice(0, -1)).toEqual(old.blocks);
  expect(upgraded.blocks.at(-1)).toMatchObject({ id: 'discovery-faq-1', type: 'discovery-faq' });
  expect(validateAttendancePage(upgraded).ok).toBe(true);
  expect(normalizeAttendancePage(upgraded)).toBe(upgraded);
  expect(normalizeAttendancePage({ ...old, script: 'custom' })).toBeNull();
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

it('round-trips each cover display mode, bounded positioning and edge padding without changing its binding', () => {
  for (const fit of ['cover', 'contain', 'fill', 'none', 'scale-down', 'repeat'] as const) {
    const document = defaultAttendancePage();
    document.blocks[0].cover = {
      fit,
      repeat: 'repeat-y',
      tileWidth: 32,
      positionX: 0,
      positionY: 100,
      padding: false,
    };
    document.blocks[1].plain = true;
    expect(validateAttendancePage(document).ok).toBe(true);
    expect(normalizeAttendancePage(document)).toEqual(document);
    expect(document.blocks[0].bindings).toEqual({ image: 'event.cover' });
  }
});
it('rejects invalid cover styles and all injected content or styles on the wrong field', () => {
  const invalid = [
    null,
    [],
    { fit: 'stretch' },
    { fit: 'javascript:bad' },
    { repeat: 'round' },
    { positionX: -1 },
    { positionY: 101 },
    { positionX: '50' },
    { positionY: 0.5 },
    { positionX: NaN },
    { tileWidth: 31 },
    { tileWidth: 513 },
    { padding: 'false' },
    { uri: 'https://another-image' },
    { background: 'red' },
  ];
  for (const cover of invalid) {
    const document = defaultAttendancePage();
    expect(
      validateAttendancePage({
        ...document,
        blocks: document.blocks.map((block, index) => (index === 0 ? { ...block, cover } : block)),
      }).ok,
    ).toBe(false);
  }
  const document = defaultAttendancePage();
  document.blocks[1].cover = { fit: 'cover' };
  expect(validateAttendancePage(document).ok).toBe(false);
  delete document.blocks[1].cover;
  document.blocks[0].plain = true;
  expect(validateAttendancePage(document).ok).toBe(false);
  document.blocks[0].plain = undefined;
  expect(
    validateAttendancePage({
      ...document,
      blocks: document.blocks.map((block, index) =>
        index === 1 ? { ...block, plain: 'yes' } : block,
      ),
    }).ok,
  ).toBe(false);
});

it('accepts independent title styles, preserves legacy plain titles, and rejects arbitrary styles', () => {
  const document = defaultAttendancePage();
  document.blocks[1].titleStyle = { background: false, border: true, padding: false };
  expect(validateAttendancePage(document).ok).toBe(true);
  expect(normalizeAttendancePage(document)).toEqual(document);
  for (const titleStyle of [{ background: 'false' }, { color: 'red' }, null, []]) {
    expect(
      validateAttendancePage({
        ...document,
        blocks: document.blocks.map((block, index) =>
          index === 1 ? { ...block, titleStyle } : block,
        ),
      }).ok,
    ).toBe(false);
  }
  document.blocks[0].titleStyle = { background: false };
  expect(validateAttendancePage(document).ok).toBe(false);
});

it('validates registration visibility switches only on the registration block', () => {
  const document = defaultAttendancePage();
  document.blocks[8].registration = { showRemaining: false, showTotal: true };
  expect(validateAttendancePage(document).ok).toBe(true);
  expect(normalizeAttendancePage(document)).toEqual(document);
  for (const registration of [
    null,
    [],
    { showRemaining: 'false' },
    { showTotal: 1 },
    { label: 'Custom text' },
  ]) {
    expect(
      validateAttendancePage({
        ...document,
        blocks: document.blocks.map((block, index) =>
          index === 8 ? { ...block, registration } : block,
        ),
      }).ok,
    ).toBe(false);
  }
  document.blocks[0].registration = { showTotal: true };
  expect(validateAttendancePage(document).ok).toBe(false);
});

it('validates shared appearance for every field and rejects arbitrary styles', () => {
  const page = defaultAttendancePage();
  page.blocks = page.blocks.map((block) => ({
    ...block,
    appearance: { background: false, border: true, padding: false },
  }));
  expect(validateAttendancePage(page).ok).toBe(true);
  for (const appearance of [{ background: 'no' }, { padding: 12 }, { color: 'red' }, null]) {
    expect(
      validateAttendancePage({
        ...page,
        blocks: page.blocks.map((block, i) => (i === 0 ? { ...block, appearance } : block)),
      }).ok,
    ).toBe(false);
  }
});
