import { act, fireEvent, render } from '@testing-library/react-native';
import { useState } from 'react';
import { CoverImageControls } from '@/components/cover-image-controls';
import type { CoverImageOptions } from '@/lib/attendance-page';
import { coverTileLayout } from '@/lib/cover-image-layout';
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
it('edits fit, repeat, precise position and padding without saving invalid partial input', async () => {
  let current: CoverImageOptions = {};
  function Harness() {
    const [value, setValue] = useState(current);
    return (
      <CoverImageControls
        value={value}
        onChange={(next) => {
          current = next;
          setValue(next);
        }}
      />
    );
  }
  const view = await render(<Harness />);
  const press = async (key: string) =>
    act(async () => fireEvent.press(view.getByText('attendancePage.coverDisplay.' + key)));
  await press('fits.repeat');
  await press('repeats.repeat-x');
  await act(async () => fireEvent.press(view.getByText('64 px')));
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendancePage.coverDisplay.horizontal'), '27'),
  );
  expect(current).toEqual({
    fit: 'repeat',
    repeat: 'repeat-x',
    tileWidth: 64,
    positionX: 27,
  });
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendancePage.coverDisplay.horizontal'), ''),
  );
  expect(current.positionX).toBe(27);
  await act(async () =>
    fireEvent.changeText(view.getByLabelText('attendancePage.coverDisplay.horizontal'), '101'),
  );
  expect(current.positionX).toBe(27);
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.coverDisplay.positions.bottomRight')),
  );
  expect(current).toMatchObject({ positionX: 100, positionY: 100 });
  expect(view.getByLabelText('attendancePage.coverDisplay.horizontal').props.value).toBe('100');
  await press('fits.fill');
  expect(view.getByLabelText('attendancePage.coverDisplay.horizontal').props.editable).toBe(false);
});
it('positions repeating tiles like CSS on each axis, preserving source aspect ratio', () => {
  expect(coverTileLayout(400, 300, 200, 100, 100, 'repeat', 50, 100)).toEqual({
    patternX: 150,
    patternY: 250,
    patternWidth: 100,
    patternHeight: 50,
    imageX: 0,
    imageY: 0,
    tileWidth: 100,
    tileHeight: 50,
  });
  expect(coverTileLayout(400, 300, 200, 100, 100, 'repeat-x', 0, 50)).toMatchObject({
    patternX: 0,
    patternY: 0,
    patternWidth: 100,
    patternHeight: 300,
    imageY: 125,
  });
  expect(coverTileLayout(400, 300, 200, 100, 100, 'repeat-y', 100, 0)).toMatchObject({
    patternX: 0,
    patternY: 0,
    patternWidth: 400,
    patternHeight: 50,
    imageX: 300,
  });
});
