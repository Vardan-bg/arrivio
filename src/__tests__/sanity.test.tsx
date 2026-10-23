import { render } from '@testing-library/react-native';
import { Text, View } from 'react-native';

function Hello() {
  return (
    <View>
      <Text>attnd.io</Text>
    </View>
  );
}

describe('test harness sanity check', () => {
  it('renders', async () => {
    const { getByText } = await render(<Hello />);
    expect(getByText('attnd.io')).toBeTruthy();
  });
});
