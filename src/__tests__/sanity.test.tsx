import { render } from '@testing-library/react-native';
import { Text, View } from 'react-native';

function Hello() {
  return (
    <View>
      <Text>Arrivio</Text>
    </View>
  );
}

describe('test harness sanity check', () => {
  it('renders', async () => {
    const { getByText } = await render(<Hello />);
    expect(getByText('Arrivio')).toBeTruthy();
  });
});
