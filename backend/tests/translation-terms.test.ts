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

it('allows a conventional singular technical term when the source uses its plural', () => {
  expect(scriptIssue('使用 cookie', 'zh-CN', 'Use cookies')).toBeNull();
  expect(scriptIssue('使用 cookie settings', 'zh-CN', 'Use cookies settings')).toContain(
    'settings',
  );
});
