import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { AttendancePreviewViewport } from '@/components/attendance-preview-viewport';
import { PreviewZoomSlider } from '@/components/preview-zoom-slider';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('fits the whole canvas without changing its layout width, and sizes scroll space to match', async () => {
  const view = await render(
    <AttendancePreviewViewport width={1472}>
      <Text>Preview</Text>
    </AttendancePreviewViewport>,
  );
  const layout = async (id: string, size: { width?: number; height?: number }) =>
    act(async () => fireEvent(view.getByTestId(id), 'layout', { nativeEvent: { layout: size } }));
  const style = (id: string) => StyleSheet.flatten(view.getByTestId(id).props.style);
  await layout('attendance-preview-viewport', { width: 960 });
  await layout('attendance-preview-canvas', { height: 1200 });
  expect(style('attendance-preview-canvas')).toMatchObject({
    width: 1472,
    transform: [{ scale: 0.65 }],
    transformOrigin: 'left top',
  });
  expect(style('attendance-preview-space')).toMatchObject({ width: 1472 * 0.65, height: 780 });
  for (let step = 0; step < 3; step++) {
    await act(async () =>
      fireEvent(view.getByLabelText('attendancePage.zoom.label'), 'accessibilityAction', {
        nativeEvent: { actionName: 'decrement' },
      }),
    );
  }
  await layout('attendance-preview-viewport', { width: 390 });
  expect(style('attendance-preview-canvas')).toMatchObject({
    width: 1472,
    transform: [{ scale: 0.5 }],
  });
  expect(style('attendance-preview-space')).toMatchObject({ width: 736, height: 600 });
  await act(async () => fireEvent.press(view.getByText('attendancePage.zoom.fit')));
  expect(style('attendance-preview-canvas')).toMatchObject({
    width: 1472,
    transform: [{ scale: 0.26 }],
  });
  await view.rerender(
    <AttendancePreviewViewport width={800}>
      <Text>Preview</Text>
    </AttendancePreviewViewport>,
  );
  expect(style('attendance-preview-canvas')).toMatchObject({
    width: 800,
    transform: [{ scale: 0.48 }],
  });
  await act(async () => fireEvent.press(view.getByLabelText('attendancePage.zoom.actual')));
  expect(style('attendance-preview-canvas')).toMatchObject({
    width: 800,
    transform: [{ scale: 1 }],
  });
  await layout('attendance-preview-canvas', { height: 1500 });
  expect(style('attendance-preview-space')).toMatchObject({ width: 800, height: 1500 });
});

it('makes the native slider adjustable with bounded screen-reader actions', async () => {
  const onChange = jest.fn();
  const view = await render(
    <PreviewZoomSlider value={50} label="Preview zoom" onChange={onChange} />,
  );
  await act(async () =>
    fireEvent(view.getByLabelText('Preview zoom'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    }),
  );
  expect(onChange).toHaveBeenLastCalledWith(55);
  await view.rerender(<PreviewZoomSlider value={10} label="Preview zoom" onChange={onChange} />);
  await act(async () =>
    fireEvent(view.getByLabelText('Preview zoom'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    }),
  );
  expect(onChange).toHaveBeenLastCalledWith(10);
  await view.rerender(<PreviewZoomSlider value={150} label="Preview zoom" onChange={onChange} />);
  await act(async () =>
    fireEvent(view.getByLabelText('Preview zoom'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    }),
  );
  expect(onChange).toHaveBeenLastCalledWith(150);
});
