import { Platform, Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';

import { PublicLink } from '@/components/public-link';

// babel-jest hoists this above the imports, so `router` below is the mock.
jest.mock('expo-router', () => ({ router: { push: jest.fn(), dismissTo: jest.fn() } }));

const push = router.push as unknown as jest.Mock;
const dismissTo = router.dismissTo as unknown as jest.Mock;
const ORIGINAL_OS = Platform.OS;

type AnchorJson = {
  type: string;
  props: { href: string; 'aria-label'?: string; onClick: (e: ModifierClick) => void };
};
type ModifierClick = { preventDefault: () => void; metaKey?: boolean; button?: number; defaultPrevented?: boolean };

describe('PublicLink', () => {
  afterEach(() => {
    push.mockClear();
    dismissTo.mockClear();
    Platform.OS = ORIGINAL_OS;
  });

  it('renders a real <a href> on web and intercepts the click for SPA nav', async () => {
    Platform.OS = 'web';
    const tree = await render(
      <PublicLink href="/en/events/1" label="Event">
        <Text>Event</Text>
      </PublicLink>,
    );
    const json = tree.toJSON() as unknown as AnchorJson;
    expect(json.type).toBe('a');
    expect(json.props.href).toBe('/en/events/1');
    // The visible anchor text is the accessible name on web; a shorter
    // aria-label made card links fail label-content-name-mismatch.
    expect(json.props['aria-label']).toBeUndefined();

    const preventDefault = jest.fn();
    json.props.onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/en/events/1');

    // Modifier-clicks must stay native (new tab / window), and not re-navigate.
    const modifier = jest.fn();
    json.props.onClick({ preventDefault: modifier, metaKey: true });
    expect(modifier).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    for (const event of [{ button: 1 }, { defaultPrevented: true }]) {
      const prevent = jest.fn();
      json.props.onClick({ preventDefault: prevent, ...event });
      expect(prevent).not.toHaveBeenCalled();
    }
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('navigates through a link-role pressable on native', async () => {
    Platform.OS = 'ios';
    const tree = await render(
      <PublicLink href="/en/queues/9" label="Clinic">
        <Text>Clinic</Text>
      </PublicLink>,
    );
    fireEvent.press(tree.getByLabelText('Clinic'));
    expect(push).toHaveBeenCalledWith('/en/queues/9');
  });

  it('pops to the target when replace is set (header logo → home)', async () => {
    Platform.OS = 'ios';
    const tree = await render(
      <PublicLink href="/en" label="attnd.io" replace>
        <Text>attnd.io</Text>
      </PublicLink>,
    );
    fireEvent.press(tree.getByLabelText('attnd.io'));
    expect(dismissTo).toHaveBeenCalledWith('/en');
    expect(push).not.toHaveBeenCalled();
  });

  it('still renders the real <a href> when replace is set', async () => {
    Platform.OS = 'web';
    const tree = await render(
      <PublicLink href="/en" label="attnd.io" replace>
        <Text>attnd.io</Text>
      </PublicLink>,
    );
    const json = tree.toJSON() as unknown as AnchorJson;
    expect(json.type).toBe('a');
    expect(json.props.href).toBe('/en');
    expect(json.props['aria-label']).toBeUndefined();
    json.props.onClick({ preventDefault: jest.fn() });
    expect(dismissTo).toHaveBeenCalledWith('/en');
    expect(push).not.toHaveBeenCalled();
  });
});
