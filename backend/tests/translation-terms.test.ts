import { expect, it } from 'vitest';
import { scriptIssue } from '../src/lib/translate';
import { aiPurposes } from '../src/lib/aiPurposes';
it.each(['zh-CN', 'hy'])('accepts source identifiers and brands for %s', (locale) => {
  const prose = locale === 'hy' ? 'Բացել' : '打开';
  for (const term of [
    'HTTPS',
    'HMAC-SHA256',
    'iframe',
    'px',
    'Apple',
    'Telegram',
    'AirPrint',
    'Chrome',
    'App Store',
    'RSS',
    'IP',
    'Ameria',
    'Crisp',
    'Webhook',
    'Cookie',
    '300px',
  ])
    expect(scriptIssue(`${prose} ${term}`, locale, `Use ${term}`)).toBeNull();
  expect(scriptIssue(`${prose} HTTPS`, locale, 'Open settings')).toContain('https');
  expect(scriptIssue(`${prose} settings`, locale, 'Open settings')).toContain('settings');
  expect(scriptIssue(`${prose} Create webhook`, locale, 'Create webhook')).toContain('create');
});
it('includes specific repair feedback', () => {
  const messages = aiPurposes['translate.locales'].messages({
    entries: { title: 'Open web page' },
    locale: 'zh-CN',
    languageName: 'Chinese',
    repairs: { title: { previous: '打开 web 页面', issue: 'untranslated Latin words: web' } },
  });
  expect(messages[1].content).toContain('打开 web 页面');
  expect(messages[1].content).toContain('untranslated Latin words: web');
});

it.each([
  ['untranslated', 'translate every ordinary word'],
  ['placeholders', 'character-for-character'],
  ['missing', 'exactly the requested keys'],
] as const)('adds only the relevant %s repair instruction', (category, expected) => {
  const messages = aiPurposes['translate.locales'].messages({
    entries: { title: 'Open web page' },
    locale: 'zh-CN',
    languageName: 'Chinese',
    repairs: { title: { previous: '打开 web 页面', issue: 'invalid', category } },
  });
  expect(messages[0].content).toContain(expected);
});

it('allows a conventional singular technical term when the source uses its plural', () => {
  expect(scriptIssue('使用 cookie', 'zh-CN', 'Use cookies')).toBeNull();
  expect(scriptIssue('使用 cookie settings', 'zh-CN', 'Use cookies settings')).toContain(
    'settings',
  );
});

it('accepts platform and provider names and context-bound ISO data without allowing ordinary prose', () => {
  for (const term of [
    'Supabase',
    'Resend',
    'Expo',
    'iOS',
    'Android',
    'Windows',
    'Linux',
    'OpenStreetMap/Nominatim',
    'ipwho.is',
    'Z.ai',
  ])
    expect(scriptIssue(`使用 ${term}`, 'zh-CN', `Use ${term}`)).toBeNull();
  expect(scriptIssue('应用 App Store', 'zh-CN', 'app-store rules')).toBeNull();
  expect(scriptIssue('金额 USD', 'zh-CN', 'Amount USD')).toBeNull();
  expect(
    scriptIssue('国家 AM, GE, IN', 'zh-CN', 'Comma-separated ISO country codes, e.g. AM, GE, IN'),
  ).toBeNull();
  expect(scriptIssue('国家 AM', 'zh-CN', 'Payment country code (e.g. AM)')).toBeNull();
  expect(scriptIssue('打开 IN', 'zh-CN', 'Sign in')).toContain('in');
  expect(scriptIssue('打开 Windows settings', 'zh-CN', 'Open Windows settings')).toContain(
    'settings',
  );
});
it('requires exact confirmation input data in every locale', () => {
  expect(scriptIssue('输入 "delete" 确认', 'zh-CN', 'Type "delete" to confirm')).toBeNull();
  expect(scriptIssue('输入 "删除" 确认', 'zh-CN', 'Type "delete" to confirm')).toContain(
    'changed confirmation token',
  );
  expect(scriptIssue('Escribe "notdelete"', 'es', 'Type "delete" to confirm')).toContain(
    'changed confirmation token',
  );
  expect(scriptIssue('Escribe "borrar"', 'es', 'Type "delete" to confirm')).toContain(
    'changed confirmation token',
  );
});
