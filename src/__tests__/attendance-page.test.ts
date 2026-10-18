import {
  createPageBlock,
  defaultAttendancePage,
  movePageBlock,
  pageBlockText,
  validateAttendancePage,
} from '@/lib/attendance-page';

it.each(['workshop', 'meetup', 'class'] as const)(
  'provides a valid %s starting design',
  (template) => {
    expect(validateAttendancePage(defaultAttendancePage(template)).ok).toBe(true);
  },
);
it('rejects missing/hidden registration, duplicate ids, extra code props and private bindings', () => {
  const page = defaultAttendancePage();
  const invalid = [
    { ...page, blocks: page.blocks.filter((b) => b.type !== 'rsvp') },
    { ...page, blocks: page.blocks.map((b) => (b.type === 'rsvp' ? { ...b, hidden: true } : b)) },
    { ...page, blocks: [...page.blocks, page.blocks[0]] },
    { ...page, script: 'alert(1)' },
    {
      ...page,
      blocks: page.blocks.map((b) =>
        b.type === 'hero' ? { ...b, bindings: { title: 'guest.email' } } : b,
      ),
    },
  ];
  for (const value of invalid) expect(validateAttendancePage(value).ok).toBe(false);
});
it('moves without changing the field sources and falls back per localized field', () => {
  const page = defaultAttendancePage();
  const about = page.blocks.find((b) => b.type === 'about')!;
  expect(movePageBlock(page, about.id, 0).blocks[0]).toEqual(about);
  const info = createPageBlock('information', 'info', 'en');
  info.content!.translations = {
    en: { heading: 'Bring', text: 'A notebook' },
    es: { heading: 'Trae' },
  };
  expect(pageBlockText(info, 'es')).toEqual({ heading: 'Trae', text: 'A notebook' });
});
