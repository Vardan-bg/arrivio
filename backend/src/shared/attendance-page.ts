/** Pure public contract shared by the app, static export and backend. */
export const PAGE_BLOCK_TYPES = [
  'cover',
  'title',
  'event-details',
  'location',
  'about',
  'capacity',
  'category',
  'organizer',
  'rsvp',
  'discovery-faq',
] as const;
export type PageBlockType = (typeof PAGE_BLOCK_TYPES)[number];
export const MAX_PAGE_BLOCKS = PAGE_BLOCK_TYPES.length;
export const COVER_IMAGE_FITS = [
  'cover',
  'contain',
  'fill',
  'none',
  'scale-down',
  'repeat',
] as const;
export const COVER_IMAGE_REPEATS = ['repeat', 'repeat-x', 'repeat-y'] as const;
export type CoverImageOptions = {
  fit?: (typeof COVER_IMAGE_FITS)[number];
  positionX?: number;
  positionY?: number;
  repeat?: (typeof COVER_IMAGE_REPEATS)[number];
  tileWidth?: number;
  padding?: boolean;
};
export type TitleBlockOptions = { background?: boolean; border?: boolean; padding?: boolean };
export const REGISTRATION_DISPLAY_DEFAULTS = { showRemaining: true, showTotal: false } as const;
export type RegistrationDisplayOptions = { showRemaining?: boolean; showTotal?: boolean };
export type PageBlock = {
  id: string;
  type: PageBlockType;
  width: 'full' | 'half' | 'shared';
  newLine?: boolean;
  weight?: number;
  size: 'compact' | 'normal' | 'large';
  hidden?: boolean;
  bindings: Record<string, string>;
  /** Presentation only; the image always comes from the bound event.cover field. */
  cover?: CoverImageOptions;
  /** Title text without a card background, border, accent or inner padding. */
  plain?: boolean;
  titleStyle?: TitleBlockOptions;
  appearance?: TitleBlockOptions;
  registration?: RegistrationDisplayOptions;
};
export function titleBlockPresentation(block: PageBlock): Required<TitleBlockOptions> {
  return {
    background: block.titleStyle?.background ?? !block.plain,
    border: block.titleStyle?.border ?? !block.plain,
    padding: block.titleStyle?.padding ?? !block.plain,
  };
}
/** Shared frame controls, retaining older saved presentation settings. */
export function pageBlockAppearance(block: PageBlock): Required<TitleBlockOptions> {
  const legacy =
    block.type === 'title'
      ? titleBlockPresentation(block)
      : {
          background: true,
          border: !(block.type === 'cover' && block.cover?.padding === false),
          padding: !(block.type === 'cover' && block.cover?.padding === false),
        };
  return { ...legacy, ...block.appearance };
}
export type AttendancePageDocument = {
  schemaVersion: 2;
  theme: {
    palette: 'system' | 'ocean' | 'forest' | 'sunset';
    spacing: 'compact' | 'normal' | 'airy';
    maxWidth?: number;
  };
  blocks: PageBlock[];
};
export type PublishedAttendancePage = {
  revision: number;
  publishedAt: string;
  document: AttendancePageDocument;
};

/**
 * Constructor contract: arrange existing public queue/event fields only.
 * Values are edited in owner/queues/[id]/manage.tsx, its TranslationEditor and
 * QueueOccurrencesSection. When adding a public editable field there, register
 * its bound block here and wire its context/renderer; never create a second value
 * in layout JSON. The mandatory FAQ derives its answers from these public facts;
 * no constructor-owned text, uploads or arbitrary bindings.
 * Private operational settings are not public blocks. RSVP reuses the existing action.
 */
export const PAGE_BINDINGS: Record<PageBlockType, Record<string, readonly string[]>> = {
  cover: { image: ['event.cover'] },
  title: { title: ['event.title'] },
  'event-details': { when: ['occurrence.timeRange'] },
  location: { where: ['event.venue'] },
  about: { text: ['event.description'] },
  capacity: { count: ['occurrence.capacity'] },
  category: { category: ['event.category'] },
  organizer: { name: ['organizer.name'] },
  rsvp: { action: ['registration.action'] },
  'discovery-faq': { answers: ['event.faq'] },
};
export const REQUIRED_PAGE_BLOCK_TYPES: readonly PageBlockType[] = [
  'title',
  'event-details',
  'rsvp',
  'discovery-faq',
];
const object = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((key) => allowed.includes(key));
export function createPageBlock(type: PageBlockType, id: string): PageBlock {
  return {
    id,
    type,
    width: 'full',
    size: 'normal',
    bindings: Object.fromEntries(
      Object.entries(PAGE_BINDINGS[type]).map(([slot, fields]) => [slot, fields[0]]),
    ),
  };
}
export function defaultAttendancePage(
  template: 'workshop' | 'meetup' | 'class' = 'workshop',
  _locale?: string,
): AttendancePageDocument {
  const layouts: Record<typeof template, PageBlockType[]> = {
    workshop: [
      'cover',
      'title',
      'event-details',
      'location',
      'about',
      'capacity',
      'category',
      'organizer',
      'rsvp',
      'discovery-faq',
    ],
    meetup: [
      'cover',
      'title',
      'organizer',
      'event-details',
      'location',
      'about',
      'category',
      'capacity',
      'rsvp',
      'discovery-faq',
    ],
    class: [
      'cover',
      'title',
      'about',
      'event-details',
      'location',
      'capacity',
      'category',
      'organizer',
      'rsvp',
      'discovery-faq',
    ],
  };
  return {
    schemaVersion: 2,
    theme: { palette: 'system', spacing: 'normal' },
    blocks: layouts[template].map((type, index) => createPageBlock(type, `${type}-${index + 1}`)),
  };
}
export function validateAttendancePage(
  value: unknown,
): { ok: true; document: AttendancePageDocument } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (
    !object(value) ||
    !keys(value, ['schemaVersion', 'theme', 'blocks']) ||
    value.schemaVersion !== 2
  )
    return fail('Unsupported page format');
  if (JSON.stringify(value).length > 32000) return fail('Page is too large');
  if (
    !object(value.theme) ||
    !keys(value.theme, ['palette', 'spacing', 'maxWidth']) ||
    !['system', 'ocean', 'forest', 'sunset'].includes(String(value.theme.palette)) ||
    !['compact', 'normal', 'airy'].includes(String(value.theme.spacing))
  )
    return fail('Invalid page style');
  if (
    value.theme.maxWidth !== undefined &&
    (!Number.isInteger(value.theme.maxWidth) ||
      Number(value.theme.maxWidth) < 640 ||
      Number(value.theme.maxWidth) > 1440)
  )
    return fail('Invalid page width');
  if (!Array.isArray(value.blocks) || value.blocks.length !== MAX_PAGE_BLOCKS)
    return fail('Keep one block for each event field');
  const ids = new Set<string>();
  const types = new Set<PageBlockType>();
  for (const block of value.blocks) {
    if (
      !object(block) ||
      !keys(block, [
        'id',
        'type',
        'width',
        'newLine',
        'weight',
        'size',
        'hidden',
        'bindings',
        'cover',
        'plain',
        'titleStyle',
        'appearance',
        'registration',
      ])
    )
      return fail('Invalid block properties');
    if (
      typeof block.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(block.id) ||
      ids.has(block.id)
    )
      return fail('Block ids must be unique');
    ids.add(block.id);
    if (
      !PAGE_BLOCK_TYPES.includes(block.type as PageBlockType) ||
      types.has(block.type as PageBlockType)
    )
      return fail('Use existing event fields once');
    const type = block.type as PageBlockType;
    types.add(type);
    if (
      block.appearance !== undefined &&
      (!object(block.appearance) ||
        !keys(block.appearance, ['background', 'border', 'padding']) ||
        Object.values(block.appearance).some((value) => typeof value !== 'boolean'))
    )
      return fail('Invalid block appearance');
    if (block.plain !== undefined && (type !== 'title' || typeof block.plain !== 'boolean'))
      return fail('Invalid title presentation');
    if (
      block.titleStyle !== undefined &&
      (type !== 'title' ||
        !object(block.titleStyle) ||
        !keys(block.titleStyle, ['background', 'border', 'padding']) ||
        Object.values(block.titleStyle).some((value) => typeof value !== 'boolean'))
    )
      return fail('Invalid title presentation');
    if (
      block.registration !== undefined &&
      (type !== 'rsvp' ||
        !object(block.registration) ||
        !keys(block.registration, ['showRemaining', 'showTotal']) ||
        Object.values(block.registration).some((value) => typeof value !== 'boolean'))
    )
      return fail('Invalid registration presentation');
    if (block.cover !== undefined) {
      const cover = block.cover;
      if (
        type !== 'cover' ||
        !object(cover) ||
        !keys(cover, ['fit', 'positionX', 'positionY', 'repeat', 'tileWidth', 'padding']) ||
        (cover.fit !== undefined &&
          !COVER_IMAGE_FITS.includes(cover.fit as CoverImageOptions['fit'] & string)) ||
        (cover.repeat !== undefined &&
          !COVER_IMAGE_REPEATS.includes(cover.repeat as CoverImageOptions['repeat'] & string)) ||
        ['positionX', 'positionY'].some(
          (axis) =>
            cover[axis] !== undefined &&
            (!Number.isInteger(cover[axis]) ||
              Number(cover[axis]) < 0 ||
              Number(cover[axis]) > 100),
        ) ||
        (cover.tileWidth !== undefined &&
          (!Number.isInteger(cover.tileWidth) ||
            Number(cover.tileWidth) < 32 ||
            Number(cover.tileWidth) > 512)) ||
        (cover.padding !== undefined && typeof cover.padding !== 'boolean')
      )
        return fail('Invalid cover presentation');
    }
    if (
      !['full', 'half', 'shared'].includes(String(block.width)) ||
      !['compact', 'normal', 'large'].includes(String(block.size))
    )
      return fail('Invalid block size');
    if (
      (block.newLine !== undefined && typeof block.newLine !== 'boolean') ||
      (block.weight !== undefined &&
        (!Number.isInteger(block.weight) || Number(block.weight) < 1 || Number(block.weight) > 12))
    )
      return fail('Invalid block layout');
    if (block.hidden !== undefined && typeof block.hidden !== 'boolean')
      return fail('Invalid visibility');
    if (REQUIRED_PAGE_BLOCK_TYPES.includes(type) && block.hidden)
      return fail('Title, date, registration and useful information must stay visible');
    if (
      !object(block.bindings) ||
      Object.keys(block.bindings).length !== Object.keys(PAGE_BINDINGS[type]).length ||
      !Object.entries(block.bindings).every(
        ([slot, field]) =>
          Object.hasOwn(PAGE_BINDINGS[type], slot) &&
          PAGE_BINDINGS[type][slot].includes(String(field)) &&
          typeof field === 'string',
      )
    )
      return fail('Use the original event field');
  }
  return { ok: true, document: value as AttendancePageDocument };
}

/** Read-only compatibility: discard retired custom content and bind existing fields. */
export function normalizeAttendancePage(value: unknown): AttendancePageDocument | null {
  const current = validateAttendancePage(value);
  if (current.ok) return current.document;
  // Upgrade saved field-only layouts without changing their order, ids or styling.
  // Writes still require the FAQ; this compatibility path only reads old documents.
  if (
    object(value) &&
    value.schemaVersion === 2 &&
    Array.isArray(value.blocks) &&
    value.blocks.length === MAX_PAGE_BLOCKS - 1 &&
    !value.blocks.some((block) => object(block) && block.type === 'discovery-faq')
  ) {
    const ids = new Set(value.blocks.map((block) => (object(block) ? block.id : null)));
    let id = 'discovery-faq';
    for (let suffix = 1; ids.has(id); suffix++) id = `discovery-faq-${suffix}`;
    const upgraded = {
      ...value,
      blocks: [...value.blocks, createPageBlock('discovery-faq', id)],
    };
    const checked = validateAttendancePage(upgraded);
    return checked.ok ? checked.document : null;
  }
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    !Array.isArray(value.blocks) ||
    value.blocks.length > 21
  )
    return null;
  const page = defaultAttendancePage();
  const blocks: PageBlock[] = [];
  const used = new Set<PageBlockType>();
  const ids = new Set<string>();
  function add(type: PageBlockType, old?: Record<string, unknown>) {
    if (used.has(type)) return;
    const base =
      typeof old?.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(old.id)
        ? old.id.slice(0, 60)
        : type;
    let id = `${base}-${type}`;
    for (let suffix = 1; ids.has(id); suffix++) id = `${base}-${type}-${suffix}`;
    ids.add(id);
    used.add(type);
    const block = createPageBlock(type, id);
    if (old) {
      if (['full', 'half', 'shared'].includes(String(old.width)))
        block.width = old.width as PageBlock['width'];
      if (['compact', 'normal', 'large'].includes(String(old.size)))
        block.size = old.size as PageBlock['size'];
      if (typeof old.newLine === 'boolean') block.newLine = old.newLine;
      if (Number.isInteger(old.weight) && Number(old.weight) >= 1 && Number(old.weight) <= 12)
        block.weight = Number(old.weight);
      if (typeof old.hidden === 'boolean' && !REQUIRED_PAGE_BLOCK_TYPES.includes(type))
        block.hidden = old.hidden;
    }
    blocks.push(block);
  }
  for (const old of value.blocks) {
    if (!object(old)) continue;
    if (old.type === 'hero') {
      add('cover', old);
      add('title', { ...old, width: 'full', size: 'normal' });
    } else if (PAGE_BLOCK_TYPES.includes(old.type as PageBlockType))
      add(old.type as PageBlockType, old);
    if (old.type === 'event-details') {
      add('location');
      add('capacity');
    }
  }
  // Every existing field has a slot, so hiding/showing never needs an Add block flow.
  const suppliedCount = blocks.length;
  for (const type of PAGE_BLOCK_TYPES) if (type !== 'rsvp') add(type);
  add('rsvp');
  const missing = blocks.splice(suppliedCount);
  // Add new field slots before registration without moving existing blocks.
  const rsvpIndex = blocks.findIndex((block) => block.type === 'rsvp');
  blocks.splice(rsvpIndex < 0 ? blocks.length : rsvpIndex, 0, ...missing);
  page.blocks = blocks;
  if (object(value.theme)) {
    const theme = value.theme;
    if (['system', 'ocean', 'forest', 'sunset'].includes(String(theme.palette)))
      page.theme.palette = theme.palette as typeof page.theme.palette;
    if (['compact', 'normal', 'airy'].includes(String(theme.spacing)))
      page.theme.spacing = theme.spacing as typeof page.theme.spacing;
    if (
      Number.isInteger(theme.maxWidth) &&
      Number(theme.maxWidth) >= 640 &&
      Number(theme.maxWidth) <= 1440
    )
      page.theme.maxWidth = Number(theme.maxWidth);
  }
  return validateAttendancePage(page).ok ? page : null;
}
export function movePageBlock(
  document: AttendancePageDocument,
  id: string,
  index: number,
): AttendancePageDocument {
  const blocks = [...document.blocks];
  const from = blocks.findIndex((block) => block.id === id);
  if (from < 0 || index < 0 || index >= blocks.length) return document;
  const [block] = blocks.splice(from, 1);
  blocks.splice(index, 0, block);
  return { ...document, blocks };
}
export function cloneAttendancePage(
  document: AttendancePageDocument,
  prefix: string,
): AttendancePageDocument {
  const current = normalizeAttendancePage(document) ?? defaultAttendancePage();
  return {
    ...current,
    blocks: current.blocks.map((block, index) => ({ ...block, id: `${prefix}-${index}` })),
  };
}
