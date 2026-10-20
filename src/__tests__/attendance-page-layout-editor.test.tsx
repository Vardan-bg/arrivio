import { useState } from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AttendancePageLayoutEditor } from '@/components/attendance-page-layout-editor';
import { defaultAttendancePage } from '@/lib/attendance-page';
import { pageBlockGroups } from '@/lib/attendance-page-layout';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

it('offers touch and keyboard actions for joining, sizing, reordering and splitting the same fields', async () => {
  let current = defaultAttendancePage();
  const title = current.blocks[1].id;
  function Harness() {
    const [document, setDocument] = useState(current);
    const [selected, setSelected] = useState<string | null>(title);
    return (
      <AttendancePageLayoutEditor
        document={document}
        selected={selected}
        onSelect={setSelected}
        onChange={(next) => {
          current = next;
          setDocument(next);
        }}
      />
    );
  }
  const view = await render(<Harness />);
  const press = async (text: string) => act(async () => fireEvent.press(view.getByText(text)));
  const pressLabel = async (text: string) =>
    act(async () => fireEvent.press(view.getByLabelText(text)));
  await press('attendancePage.layout.joinAbove');
  expect(pageBlockGroups(current.blocks)[0].map((block) => block.type)).toEqual(['cover', 'title']);
  await pressLabel('attendancePage.weights.3');
  expect(current.blocks[1].weight).toBe(3);
  await pressLabel('attendancePage.layout.moveLeft attendancePage.blocks.title');
  expect(pageBlockGroups(current.blocks)[0].map((block) => block.type)).toEqual(['title', 'cover']);
  await press('attendancePage.layout.ownRow');
  expect(
    pageBlockGroups(current.blocks)
      .slice(0, 2)
      .map((row) => row.map((block) => block.type)),
  ).toEqual([['cover'], ['title']]);
  await pressLabel('attendancePage.layout.rowUp attendancePage.blocks.title');
  expect(current.blocks[0].id).toBe(title);
  expect(current.blocks[0]).toMatchObject({ width: 'full', weight: 3 });
  expect(current.blocks).toHaveLength(10);
});

it('keeps hidden fields selectable without adding them to the row map or revealing them', async () => {
  const document = defaultAttendancePage();
  document.blocks[3].hidden = true;
  const onChange = jest.fn();
  const onSelect = jest.fn();
  const view = await render(
    <AttendancePageLayoutEditor
      document={document}
      selected={null}
      onSelect={onSelect}
      onChange={onChange}
    />,
  );
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.editBlock attendancePage.blocks.location')),
  );
  expect(onSelect).toHaveBeenCalledWith(document.blocks[3].id);
  expect(onChange).not.toHaveBeenCalled();
  expect(view.getAllByTestId(/^layout-row-/)).toHaveLength(document.blocks.length - 1);
});

it('disables structural changes while publishing', async () => {
  const document = defaultAttendancePage();
  const onChange = jest.fn();
  const view = await render(
    <AttendancePageLayoutEditor
      document={document}
      selected={document.blocks[1].id}
      disabled
      onSelect={jest.fn()}
      onChange={onChange}
    />,
  );
  await act(async () => fireEvent.press(view.getByText('attendancePage.layout.joinAbove')));
  await act(async () =>
    fireEvent.press(view.getByLabelText('attendancePage.layout.rowUp attendancePage.blocks.title')),
  );
  expect(onChange).not.toHaveBeenCalled();
});
