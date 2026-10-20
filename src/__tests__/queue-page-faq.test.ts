import { createInstance } from 'i18next';
import { queuePageAnswers } from '@/lib/queue-page-faq';
import type { Queue } from '@/types/entities';
import en from '@/i18n/locales/en.json';

it('shows current public booking facts without personal booking details or invented availability', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation: en } } });
  const queue = {
    id: 'service',
    name: 'Haircut',
    address: '12 Main Street',
    city: 'Yerevan',
    state_region: null,
    postcode: '0001',
    country: 'Armenia',
    organization_name: 'Studio',
    is_paid: true,
    ticket_price: 1000,
    currency: 'AMD',
    confirmation_code: 'PRIVATE',
    clientName: 'PRIVATE',
  } as unknown as Queue;
  const answers = queuePageAnswers(queue, 'en', i18n.t);
  expect(answers.map((answer) => answer.answer)).toEqual([
    '12 Main Street, Yerevan, 0001, Armenia',
    'Studio',
    '1000 AMD',
  ]);
  expect(JSON.stringify(answers)).not.toContain('PRIVATE');
  expect(answers.find((answer) => answer.key === 'dates')).toBeUndefined();
  expect(queuePageAnswers({ ...queue, is_paid: false }, 'en', i18n.t).at(-1)?.answer).toBe(
    en.discoverability.free,
  );
});
