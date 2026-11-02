/** Transactional attendance copy. Public UI languages and email languages have
 * separate lifecycles; unsupported email locales fall back through emailCopy. */
import { normalizeEmailLocale } from './email-copy';

const copy = {
  en: {
    test: 'Test',
    testHint:
      'This is a preview sent only to the event owner. It is not a registration or an admission pass.',
    reminder: 'Event reminder',
    invite: 'Guest list invitation',
    inviteBody: 'You were added to the guest list.',
    nextInvite: 'Next event invitation',
    nextInviteBody: 'You opted in to future events. Join us at',
    changed: 'Event details changed',
    previous: 'Previously',
    now: 'Now',
    going: 'Your place is confirmed.',
    maybe: 'You have not confirmed a place yet.',
    waitlisted: 'You are on the waitlist. A place is not confirmed yet.',
    manage: 'Open your registration to view your QR code or cancel.',
  },
  es: {
    test: 'Prueba',
    testHint:
      'Esta vista previa se envía solo al organizador. No es una inscripción ni una entrada.',
    reminder: 'Recordatorio del evento',
    invite: 'Invitación a la lista de invitados',
    inviteBody: 'Te añadieron a la lista de invitados.',
    nextInvite: 'Invitación al próximo evento',
    nextInviteBody: 'Diste tu consentimiento para futuros eventos. Acompáñanos en',
    changed: 'Los detalles del evento cambiaron',
    previous: 'Antes',
    now: 'Ahora',
    going: 'Tu plaza está confirmada.',
    maybe: 'Aún no has confirmado una plaza.',
    waitlisted: 'Estás en la lista de espera. Tu plaza aún no está confirmada.',
    manage: 'Abre tu registro para ver el código QR o cancelar.',
  },
  ru: {
    test: 'Тест',
    testHint: 'Это пробное сообщение только для организатора, а не регистрация или пропуск.',
    reminder: 'Напоминание о событии',
    invite: 'Приглашение в список гостей',
    inviteBody: 'Вас добавили в список гостей.',
    nextInvite: 'Приглашение на следующее событие',
    nextInviteBody: 'Вы согласились получать приглашения на будущие события. Приходите на',
    changed: 'Данные события изменились',
    previous: 'Раньше',
    now: 'Теперь',
    going: 'Ваше место подтверждено.',
    maybe: 'Вы ещё не подтвердили участие.',
    waitlisted: 'Вы в списке ожидания. Место пока не подтверждено.',
    manage: 'Откройте регистрацию, чтобы показать QR-код или отменить участие.',
  },
  hy: {
    test: 'Փորձարկում',
    testHint:
      'Սա փորձնական հաղորդագրություն է միայն կազմակերպչի համար, ոչ գրանցում կամ մուտքի անցագիր։',
    reminder: 'Միջոցառման հիշեցում',
    invite: 'Հրավեր հյուրերի ցանկից',
    inviteBody: 'Ձեզ ավելացրել են հյուրերի ցանկում։',
    nextInvite: 'Հրավեր հաջորդ միջոցառմանը',
    nextInviteBody: 'Դուք համաձայնել եք ապագա միջոցառումների հրավերներին։ Միացեք',
    changed: 'Միջոցառման տվյալները փոխվել են',
    previous: 'Նախկինում',
    now: 'Այժմ',
    going: 'Ձեր տեղը հաստատված է։',
    maybe: 'Դուք դեռ չեք հաստատել մասնակցությունը։',
    waitlisted: 'Դուք սպասման ցուցակում եք։ Տեղը դեռ հաստատված չէ։',
    manage: 'Բացեք գրանցումը՝ QR կոդը տեսնելու կամ մասնակցությունը չեղարկելու համար։',
  },
};

export function attendanceMessageCopy(locale: string | null | undefined) {
  return copy[normalizeEmailLocale(locale) as keyof typeof copy] ?? copy.en;
}
