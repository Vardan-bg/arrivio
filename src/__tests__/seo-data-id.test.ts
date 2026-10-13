import { readInitialDiscovery } from '@/lib/public/discovery';
import { readInitial } from '@/lib/public/entities';
import { seoDataId } from '@/lib/seo/data-id';

type StubElement = { textContent: string };

function withDocument(elements: Record<string, StubElement>, run: () => void) {
  const globals = globalThis as { document?: unknown };
  const original = globals.document;
  globals.document = { getElementById: (id: string) => elements[id] ?? null };
  try {
    run();
  } finally {
    if (original === undefined) delete globals.document;
    else globals.document = original;
  }
}

describe('hydration payload ids', () => {
  it('home reads only its own serialized feed, never another page payload', () => {
    withDocument(
      {
        [seoDataId('home:en')]: {
          textContent: '{"events":[],"services":[],"popular":[],"range":"today"}',
        },
      },
      () => {
        expect(readInitialDiscovery<{ range: string }>('home:en')?.range).toBe('today');
        // A payload element of another page or locale must not leak in.
        expect(readInitialDiscovery('home:ru')).toBeNull();
        expect(readInitialDiscovery('category:government:en')).toBeNull();
      },
    );
  });

  it('an entity payload is keyed per entity', () => {
    withDocument({ [seoDataId('organization:abc')]: { textContent: '{"id":"abc"}' } }, () => {
      expect(readInitial<{ id: string }>('organization:abc')?.id).toBe('abc');
      expect(readInitial('queue:abc')).toBeNull();
    });
  });
});
