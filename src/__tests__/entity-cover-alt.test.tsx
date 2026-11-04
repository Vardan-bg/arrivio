import { act, render, waitFor } from '@testing-library/react-native';

import { EntityCover } from '@/components/entity-cover';

let mockImageProps: Record<string, unknown> | null = null;
jest.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => {
    mockImageProps = props;
    return null;
  },
}));

it('marks the decorative cover image with an explicit empty alt', async () => {
  mockImageProps = null;
  await render(<EntityCover uri="https://cdn/cover.jpg" category="food" size="md" />);
  expect(mockImageProps).toMatchObject({ alt: '', accessible: false, accessibilityLabel: '' });
});

it('requests a card-sized Supabase render variant instead of the original', async () => {
  mockImageProps = null;
  await render(
    <EntityCover
      uri="https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg"
      category="food"
      size="md"
    />,
  );
  const props = mockImageProps as Record<string, unknown> | null;
  expect(String((props?.source as { uri?: string })?.uri)).toContain(
    '/storage/v1/render/image/public/queue-covers/u/1.jpg?',
  );
  expect(String((props?.source as { uri?: string })?.uri)).toContain('width=256');
});

it('falls back to the public object when the render endpoint is unavailable', async () => {
  mockImageProps = null;
  await render(
    <EntityCover
      uri="https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg"
      category="food"
      size="sm"
    />,
  );
  const first = mockImageProps as Record<string, unknown> | null;
  expect(String((first?.source as { uri?: string })?.uri)).toContain('/render/image/');
  await act(async () => {
    (first?.onError as (() => void) | undefined)?.();
  });
  await waitFor(() => {
    const next = mockImageProps as Record<string, unknown> | null;
    expect(String((next?.source as { uri?: string })?.uri)).toContain('/object/public/');
  });
});

it('retries image variants when a reused cover changes its source', async () => {
  const firstUri = 'https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg';
  const view = await render(<EntityCover uri={firstUri} />);
  await act(async () => {
    (mockImageProps?.onError as () => void)();
  });
  expect(mockImageProps?.source).toEqual({ uri: firstUri });
  await view.rerender(<EntityCover uri={firstUri.replace('1.jpg', '2.jpg')} />);
  expect((mockImageProps?.source as { uri: string }).uri).toContain('/render/image/');
  expect((mockImageProps?.source as { uri: string }).uri).toContain('2.jpg');
});

it('preserves the original aspect ratio for a custom focal position', async () => {
  await render(
    <EntityCover
      uri="https://proj.supabase.co/storage/v1/object/public/queue-covers/u/1.jpg"
      contentPosition="top"
    />,
  );
  expect((mockImageProps?.source as { uri: string }).uri).not.toContain('height=');
});
