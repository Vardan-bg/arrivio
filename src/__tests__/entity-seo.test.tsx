import { act, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { EntitySeo } from '@/components/public/entity-seo';
import { getPublicQueue, readInitial } from '@/lib/public/entities';

jest.mock('@/lib/public/entities', () => ({ getPublicQueue: jest.fn(), readInitial: jest.fn() }));
jest.mock('@/lib/seo/available-locales', () => ({ availableLocales: () => ['en'] }));
jest.mock('@/lib/seo/generator', () => ({ generateSeo: () => ({ robots: 'index,follow' }) }));
jest.mock('@/components/no-index-head', () => ({
  NoIndexHead: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>noindex,follow</Text>;
  },
}));
jest.mock('@/components/seo-head', () => ({
  SeoData: () => null,
  SeoHead: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text>index,follow</Text>;
  },
}));

beforeEach(() => {
  jest.mocked(getPublicQueue).mockReset();
  jest.mocked(readInitial).mockReturnValue(null);
});

it('fails closed when a direct-link entity is not readable', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    jest.mocked(getPublicQueue).mockResolvedValue(null);
    const screen = await render(<EntitySeo kind="queue" id="unlisted" locale="en" />);
    expect(screen.getByText('noindex,follow')).toBeTruthy();
  } finally {
    os.restore();
  }
});
it('does not keep the previous entity metadata after changing the entity id', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    jest
      .mocked(getPublicQueue)
      .mockResolvedValueOnce({ id: 'listed' } as Awaited<ReturnType<typeof getPublicQueue>>);
    const screen = await render(<EntitySeo kind="queue" id="listed" locale="en" />);
    expect(screen.getByText('index,follow')).toBeTruthy();
    let resolve!: (value: null) => void;
    jest.mocked(getPublicQueue).mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    await screen.rerender(<EntitySeo kind="queue" id="hidden" locale="en" />);
    expect(screen.getByText('noindex,follow')).toBeTruthy();
    await act(async () => resolve(null));
    expect(screen.getByText('noindex,follow')).toBeTruthy();
  } finally {
    os.restore();
  }
});

it.each([true, false])('preserves known SEO on a transport failure (cached=%s)', async (cached) => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    jest.mocked(readInitial).mockReturnValue(cached ? { id: 'listed' } : null);
    jest.mocked(getPublicQueue).mockRejectedValue(new Error('temporary network failure'));
    const screen = await render(<EntitySeo kind="queue" id="listed" locale="en" />);
    expect(screen.getByText(cached ? 'index,follow' : 'noindex,follow')).toBeTruthy();
  } finally {
    os.restore();
  }
});

it('replaces cached SEO when revalidation authoritatively reports a missing entity', async () => {
  const os = jest.replaceProperty(Platform, 'OS', 'web');
  try {
    jest.mocked(readInitial).mockReturnValue({ id: 'listed' });
    jest.mocked(getPublicQueue).mockResolvedValue(null);
    const screen = await render(<EntitySeo kind="queue" id="listed" locale="en" />);
    expect(screen.getByText('noindex,follow')).toBeTruthy();
  } finally {
    os.restore();
  }
});
