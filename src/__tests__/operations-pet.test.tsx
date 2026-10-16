import { render } from '@testing-library/react-native';
import { OperationsPet } from '@/components/operations-pet';

it.each([false, true])(
  'keeps detailed pet art decorative and non-interactive (dog=%s)',
  async (dog) => {
    const ui = await render(<OperationsPet dog={dog} color="#1266cc" />);
    const id = dog ? 'operations-dog-art' : 'operations-cat-art';
    expect(ui.queryByTestId(id)).toBeNull(); // decorative art stays out of screen-reader queries
    const art = ui.getByTestId(id, { includeHiddenElements: true });
    expect(art.props.width).toBe(48);
    expect(art.props.height).toBe(48);
    expect(art.props.pointerEvents).toBe('none');
  },
);
