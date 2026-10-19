import { render } from '@testing-library/react-native';

// NativeWind skips its native css interop under NODE_ENV=test. Register it for
// this suite so the Pressable style-drop regression below exercises the real
// interop path (it flattened the `(state) => style` form to `{}` on native).
import 'react-native-css-interop/dist/runtime/components';

import { Pressable } from '@/components/ui/pressable';

describe('Pressable', () => {
  it('keeps a function style intact through css interop', async () => {
    const style = ({ pressed }: { pressed: boolean }) => ({
      flexDirection: 'row' as const,
      opacity: pressed ? 0.5 : 1,
    });

    const { getByTestId } = await render(<Pressable testID="p" style={style} />);

    expect(getByTestId('p')).toHaveStyle({ flexDirection: 'row', opacity: 1 });
  });
});
