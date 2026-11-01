import { fireEvent, render } from '@testing-library/react-native';
import { Share } from 'react-native';

import { ShareRow } from '@/components/share-row';

jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));

const URL_ = 'https://attnd.io/en/events/e-1';

describe('ShareRow', () => {
  it('opens the native system sheet with the link and description', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const ui = await render(<ShareRow url={URL_} title="Yoga in the park" description="Flow" />);

    fireEvent.press(ui.getByText('More…'));

    expect(share).toHaveBeenCalledWith({
      message: `Yoga in the park\n\nFlow\n\n${URL_}`,
      url: URL_,
      title: 'Yoga in the park',
    });
    share.mockRestore();
  });
});
