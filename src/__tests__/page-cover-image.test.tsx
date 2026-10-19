import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Image as NativeImage } from 'react-native';
import { PageCoverImage } from '@/components/page-cover-image';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
it('uses source aspect ratio and the selected axes for a native repeating cover, then returns to the normal image', async () => {
  const size = jest
    .spyOn(NativeImage, 'getSize')
    .mockImplementation(() => Promise.resolve({ width: 200, height: 100 }));
  try {
    const view = await render(
      <PageCoverImage
        uri="https://cdn/cover.jpg"
        style={{ width: 400, height: 300 }}
        options={{ fit: 'repeat', repeat: 'repeat-x', tileWidth: 100, positionX: 0, positionY: 50 }}
      />,
    );
    await act(async () =>
      fireEvent(view.getByTestId('repeated-cover-image'), 'layout', {
        nativeEvent: { layout: { width: 400, height: 300 } },
      }),
    );
    await waitFor(() => expect(view.getByTestId('cover-repeat-tile')).toBeTruthy());
    expect(size).toHaveBeenCalledWith('https://cdn/cover.jpg');
    expect(view.getByTestId('cover-repeat-tile').props).toMatchObject({
      x: 0,
      y: 125,
      width: 100,
      height: 50,
    });
    await view.rerender(
      <PageCoverImage
        uri="https://cdn/cover.jpg"
        style={{ width: 400, height: 300 }}
        options={{ fit: 'contain' }}
      />,
    );
    expect(view.queryByTestId('repeated-cover-image')).toBeNull();
    expect(view.getByTestId('entity-cover-image').props.contentFit).toBe('contain');
  } finally {
    size.mockRestore();
  }
});
it('keeps the category cover when no uploaded image exists, even with repeat selected', async () => {
  const view = await render(
    <PageCoverImage
      style={{ width: 400, height: 300 }}
      options={{ fit: 'repeat', padding: false }}
      category="food"
    />,
  );
  expect(view.getByTestId('entity-cover-placeholder')).toBeTruthy();
  expect(view.queryByTestId('repeated-cover-image')).toBeNull();
});
