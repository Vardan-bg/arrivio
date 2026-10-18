import { shareTargets } from '@/lib/share';

const URL_ = 'https://arrivio.app/en/events/e-1';
const TITLE = 'Yoga in the park';
const DESCRIPTION = 'Morning flow for all levels.';

function target(key: string) {
  const found = shareTargets({
    url: URL_,
    title: TITLE,
    description: DESCRIPTION,
    emailLabel: 'Email',
  }).find((t) => t.key === key);
  if (!found) throw new Error(`missing target ${key}`);
  return found;
}

describe('shareTargets', () => {
  it('sends title + url to X and lets the card carry the rest', () => {
    const { href } = target('x');
    const params = new URL(href).searchParams;
    expect(params.get('text')).toBe(TITLE);
    expect(params.get('url')).toBe(URL_);
    expect(params.get('description')).toBeNull();
  });

  it('sends only the url to Facebook (sharer ignores text params)', () => {
    const { href } = target('facebook');
    const params = new URL(href).searchParams;
    expect(params.get('u')).toBe(URL_);
    expect(params.size).toBe(1);
  });

  it('sends title, description and link as WhatsApp message text', () => {
    const params = new URL(target('whatsapp').href).searchParams;
    const text = params.get('text') ?? '';
    expect(text).toContain(TITLE);
    expect(text).toContain(DESCRIPTION);
    expect(text).toContain(URL_);
  });

  it('sends url + title/description text to Telegram', () => {
    const params = new URL(target('telegram').href).searchParams;
    expect(params.get('url')).toBe(URL_);
    expect(params.get('text')).toBe(`${TITLE}\n\n${DESCRIPTION}`);
  });

  it('sends subject + description/body to email', () => {
    const params = new URL(target('email').href).searchParams;
    expect(params.get('subject')).toBe(TITLE);
    expect(params.get('body')).toBe(`${DESCRIPTION}\n\n${URL_}`);
  });

  it('omits an empty description instead of leaving blank blocks', () => {
    const telegram = shareTargets({
      url: URL_,
      title: TITLE,
      description: null,
      emailLabel: 'Email',
    }).find((t) => t.key === 'telegram');
    expect(new URL(telegram!.href).searchParams.get('text')).toBe(TITLE);
  });
});
