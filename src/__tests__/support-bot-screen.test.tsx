import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import SupportBotScreen from '@/app/[locale]/(app)/admin/support-bot';
import { useAuth } from '@/contexts/auth';
import { useSupport } from '@/contexts/support';
import {
  askSupportBot,
  getSupportBotInfo,
  type SupportBotInfo,
  type SupportBotReply,
} from '@/lib/api/support-bot';
import english from '@/i18n/locales/en.json';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key
        .split('.')
        .reduce<unknown>(
          (value, part) => (value as Record<string, unknown>)?.[part],
          jest.requireActual('@/i18n/locales/en.json'),
        ) ?? key,
  }),
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  return {
    Stack: { Screen: () => null },
    Redirect: ({ href }: { href: string }) =>
      React.createElement(Text, { testID: 'redirect' }, href),
    Link: ({ href, children }: { href: string; children: React.ReactNode }) =>
      React.createElement(Text, { accessibilityRole: 'link', accessibilityLabel: href }, children),
  };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'View' }));
jest.mock('@/components/no-index-head', () => ({ NoIndexHead: () => null }));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => jest.requireActual('@/constants/theme').Colors.light,
}));
jest.mock('@/contexts/auth', () => ({ useAuth: jest.fn() }));
jest.mock('@/contexts/locale', () => ({ useLocale: () => ({ locale: 'es' }) }));
jest.mock('@/contexts/support', () => ({ useSupport: jest.fn() }));
jest.mock('@/lib/i18n/href', () => ({ lhref: (path: string) => `/es${path}` }));
jest.mock('@/lib/api/support-bot', () => ({
  askSupportBot: jest.fn(),
  getSupportBotInfo: jest.fn(),
}));

const copy = english.supportBot;
const topic = {
  id: 'publish-attendance-page',
  title: 'Design and publish an attendance RSVP page',
  summary: 'Open the page builder and publish the design.',
};
const info: SupportBotInfo = {
  topics: [topic],
  aiAvailable: false,
  sourceRevision: 'reviewed-revision',
  answerLocale: 'en',
};
function reply(text = 'Open the reviewed page builder.'): SupportBotReply {
  return {
    kind: 'guide',
    text,
    engine: 'knowledge',
    sourceRevision: info.sourceRevision,
    guide: {
      id: topic.id,
      title: topic.title,
      locale: 'en',
      prerequisites: ['Sign in as the event owner.'],
      steps: [
        {
          text: 'Choose Page builder.',
          href: '/es/owner/queues/event-id/page',
          missingParameters: [],
        },
      ],
      outcome: 'Publish page makes the design live.',
      cautions: ['Saving a draft does not publish it.'],
    },
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}
const openSupport = jest.fn();
function signedIn(admin = true) {
  jest.mocked(useAuth).mockReturnValue({
    user: { id: 'admin-user' },
    profile: { is_admin: admin },
    isLoading: false,
  } as ReturnType<typeof useAuth>);
}
async function ready() {
  const ui = await render(<SupportBotScreen />);
  await ui.findByRole('button', { name: topic.title });
  return ui;
}
async function sendQuestion(ui: Awaited<ReturnType<typeof ready>>, message: string) {
  await fireEvent.changeText(ui.getByLabelText(copy.question), message);
  await fireEvent.press(ui.getByRole('button', { name: copy.send }));
  await waitFor(() => expect(askSupportBot).toHaveBeenCalled());
}

beforeEach(() => {
  jest.clearAllMocks();
  signedIn();
  jest.mocked(useSupport).mockReturnValue(openSupport);
  openSupport.mockReset().mockResolvedValue(undefined);
  jest.mocked(getSupportBotInfo).mockReset().mockResolvedValue(info);
  jest.mocked(askSupportBot).mockReset().mockResolvedValue(reply());
});

it('redirects non-admin accounts without fetching preview information', async () => {
  signedIn(false);
  const ui = await render(<SupportBotScreen />);
  expect(ui.getByTestId('redirect')).toHaveTextContent('/es/');
  expect(ui.queryByText(copy.title)).toBeNull();
  expect(getSupportBotInfo).not.toHaveBeenCalled();
  expect(askSupportBot).not.toHaveBeenCalled();
});
it('shows a conversational explanation and sends its source context with a follow-up', async () => {
  jest
    .mocked(askSupportBot)
    .mockResolvedValue({
      kind: 'answer',
      engine: 'ai',
      sourceRevision: info.sourceRevision,
      sourceIds: ['app-overview'],
      text: 'attnd.io helps people book visits and organize events.',
    });
  const ui = await ready();
  await sendQuestion(ui, 'What is this app about?');
  await ui.findByText('attnd.io helps people book visits and organize events.');
  await sendQuestion(ui, 'And for organizers?');
  await waitFor(() =>
    expect(askSupportBot).toHaveBeenLastCalledWith({
      message: 'And for organizers?',
      context: { role: 'owner', locale: 'es' },
      previousSourceIds: ['app-overview'],
    }),
  );
});

it('sends an explicit topic ID and selected context, then displays reviewed guidance', async () => {
  const ui = await ready();
  await fireEvent.press(ui.getByRole('button', { name: english.queue.modeAttendance }));
  await fireEvent.press(ui.getByRole('button', { name: topic.title }));
  await waitFor(() =>
    expect(askSupportBot).toHaveBeenCalledWith({
      message: topic.title,
      guideId: topic.id,
      context: { role: 'owner', mode: 'attendance', locale: 'es' },
    }),
  );
  expect(await ui.findByText('Open the reviewed page builder.')).toBeTruthy();
  expect(ui.getByText('Saving a draft does not publish it.')).toBeTruthy();
  expect(ui.getByRole('link', { name: '/es/owner/queues/event-id/page' })).toBeTruthy();
  expect(ui.getByText(copy.guidesReady)).toBeTruthy();
});

it('trims a typed question and preserves the preceding guide for follow-up context', async () => {
  const ui = await ready();
  await sendQuestion(ui, '  How can I publish my page?  ');
  expect(askSupportBot).toHaveBeenNthCalledWith(1, {
    message: 'How can I publish my page?',
    context: { role: 'owner', locale: 'es' },
  });
  await ui.findByText('Open the reviewed page builder.');
  await sendQuestion(ui, 'Where is the publish action?');
  expect(askSupportBot).toHaveBeenNthCalledWith(2, {
    message: 'Where is the publish action?',
    previousGuideId: topic.id,
    context: { role: 'owner', locale: 'es' },
  });
});

it('uses the changed role and mode without carrying a previous guide into a new context', async () => {
  const ui = await ready();
  await sendQuestion(ui, 'Publish my attendance page');
  await ui.findByText('Open the reviewed page builder.');
  await fireEvent.press(ui.getByRole('button', { name: english.role.user }));
  await fireEvent.press(ui.getByRole('button', { name: english.queue.modeBooking }));
  await sendQuestion(ui, 'How do I book?');
  expect(askSupportBot).toHaveBeenNthCalledWith(2, {
    message: 'How do I book?',
    context: { role: 'user', mode: 'booking', locale: 'es' },
  });
});

it('shows a safe request failure without rendering raw provider or credential errors', async () => {
  jest.mocked(askSupportBot).mockRejectedValue(new Error('provider body: password=private-value'));
  const ui = await ready();
  await sendQuestion(ui, 'How can I publish?');
  expect(await ui.findByRole('alert')).toHaveTextContent(copy.error);
  expect(ui.queryByText(/private-value|provider body/)).toBeNull();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', true);
});

it('retries loading the topic list after a safe initial information error', async () => {
  jest.mocked(getSupportBotInfo).mockRejectedValueOnce(new Error('internal configuration details'));
  const ui = await render(<SupportBotScreen />);
  expect(await ui.findByRole('alert')).toHaveTextContent(copy.error);
  expect(ui.queryByText(/internal configuration/)).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: english.common.retry }));
  await ui.findByRole('button', { name: topic.title });
  expect(getSupportBotInfo).toHaveBeenCalledTimes(2);
});

it('pauses immediately for human support and ignores a late pending bot answer', async () => {
  const pending = deferred<SupportBotReply>();
  jest.mocked(askSupportBot).mockReturnValueOnce(pending.promise);
  const ui = await ready();
  await sendQuestion(ui, 'Where is my page?');
  await fireEvent.press(ui.getByRole('button', { name: copy.human }));
  await waitFor(() => expect(openSupport).toHaveBeenCalledWith('es'));
  expect(ui.getByText(copy.stopped)).toBeTruthy();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', false);
  await act(async () => {
    pending.resolve(reply('Late answer must stay hidden.'));
  });
  expect(ui.queryByText('Late answer must stay hidden.')).toBeNull();
  await fireEvent.press(ui.getByRole('button', { name: copy.send }));
  expect(askSupportBot).toHaveBeenCalledTimes(1);
});

it('keeps automation paused when opening human support fails', async () => {
  openSupport.mockRejectedValue(new Error('Crisp internal failure'));
  const ui = await ready();
  await fireEvent.press(ui.getByRole('button', { name: copy.human }));
  expect(await ui.findByRole('alert')).toHaveTextContent(copy.error);
  expect(ui.getByText(copy.stopped)).toBeTruthy();
  expect(ui.queryByText('Crisp internal failure')).toBeNull();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', false);
});

it('starts a new conversation after handoff and clears the previous guide', async () => {
  const ui = await ready();
  await sendQuestion(ui, 'Show the publish guide');
  await ui.findByText('Open the reviewed page builder.');
  await fireEvent.press(ui.getByRole('button', { name: copy.human }));
  await waitFor(() => expect(openSupport).toHaveBeenCalled());
  await fireEvent.press(ui.getByRole('button', { name: copy.restart }));
  expect(ui.queryByText(copy.stopped)).toBeNull();
  expect(ui.queryByText('Open the reviewed page builder.')).toBeNull();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', true);
  await sendQuestion(ui, 'A new question');
  expect(askSupportBot).toHaveBeenNthCalledWith(2, {
    message: 'A new question',
    context: { role: 'owner', locale: 'es' },
  });
});

it('pauses on a bot handoff response until a new conversation is requested', async () => {
  jest.mocked(askSupportBot).mockResolvedValueOnce({
    kind: 'handoff',
    text: 'Please open human support.',
    engine: 'knowledge',
    sourceRevision: info.sourceRevision,
  });
  const ui = await ready();
  await sendQuestion(ui, 'I want a person');
  await ui.findByText('Please open human support.');
  expect(ui.getByText(copy.stopped)).toBeTruthy();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', false);
  expect(openSupport).not.toHaveBeenCalled();
});

it('ignores a pending answer after its role or mode context changes', async () => {
  const pending = deferred<SupportBotReply>();
  jest.mocked(askSupportBot).mockReturnValueOnce(pending.promise);
  const ui = await ready();
  await sendQuestion(ui, 'Publish my page');
  await fireEvent.press(ui.getByRole('button', { name: english.role.user }));
  await act(async () => {
    pending.resolve(reply('An owner answer from the old context.'));
  });
  expect(ui.queryByText('An owner answer from the old context.')).toBeNull();
});

it.each([
  ['role', english.role.user],
  ['mode', english.queue.modeAttendance],
])('preserves an opt-out when the %s context changes', async (_field, label) => {
  jest.mocked(askSupportBot).mockResolvedValueOnce({
    kind: 'stopped',
    text: 'The assistant has stopped.',
    engine: 'knowledge',
    sourceRevision: info.sourceRevision,
  });
  const ui = await ready();
  await sendQuestion(ui, 'Stop replying');
  await ui.findByText('The assistant has stopped.');
  await fireEvent.press(ui.getByRole('button', { name: label }));
  expect(ui.getByText(copy.stopped)).toBeTruthy();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', false);
  await fireEvent.press(ui.getByRole('button', { name: copy.send }));
  expect(askSupportBot).toHaveBeenCalledTimes(1);
  await fireEvent.press(ui.getByRole('button', { name: copy.restart }));
  expect(ui.queryByText(copy.stopped)).toBeNull();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', true);
});

it('finishes metadata loading after a new conversation is started during the load', async () => {
  const pendingInfo = deferred<SupportBotInfo>();
  jest.mocked(getSupportBotInfo).mockReturnValueOnce(pendingInfo.promise);
  const ui = await render(<SupportBotScreen />);
  await waitFor(() => expect(getSupportBotInfo).toHaveBeenCalledTimes(1));
  await fireEvent.press(ui.getByRole('button', { name: copy.restart }));
  expect(ui.queryByRole('button', { name: topic.title })).toBeNull();
  await act(async () => {
    pendingInfo.resolve(info);
  });
  await ui.findByRole('button', { name: topic.title });
  await sendQuestion(ui, 'How do I publish my page?');
  expect(askSupportBot).toHaveBeenCalledWith({
    message: 'How do I publish my page?',
    context: { role: 'owner', locale: 'es' },
  });
});

it('loads metadata after opening human support without lifting the pause', async () => {
  const pendingInfo = deferred<SupportBotInfo>();
  jest.mocked(getSupportBotInfo).mockReturnValueOnce(pendingInfo.promise);
  const ui = await render(<SupportBotScreen />);
  await fireEvent.press(ui.getByRole('button', { name: copy.human }));
  await act(async () => {
    pendingInfo.resolve(info);
  });
  expect(ui.getByText(copy.guidesReady)).toBeTruthy();
  expect(ui.getByText(copy.stopped)).toBeTruthy();
  expect(ui.getByLabelText(copy.question)).toHaveProp('editable', false);
  await fireEvent.press(ui.getByRole('button', { name: copy.restart }));
  await sendQuestion(ui, 'Find my management page');
  expect(askSupportBot).toHaveBeenCalledTimes(1);
});
