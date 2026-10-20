/**
 * Localized transactional-email copy.
 *
 * Every template builder in `email.ts` picks its chrome (subjects, labels,
 * link text) by the recipient's stored `profiles.locale`; the notification
 * outbox rows are built in the same language at enqueue time so push content
 * and email content match. Attendance guests retain their RSVP page locale;
 * unsupported or missing email locales fall back to English.
 *
 * A missing or unknown locale degrades to English, never to a broken mail,
 * so every dictionary keeps exactly the same keys.
 */

export type EmailCopy = {
  /** Shared email layout */
  emailLinkFallback: string;
  emailFooter: string;
  attendanceWhen: string;
  attendanceWhere: string;
  /** Attendance confirmation */
  attendanceSubject: (v: { event: string }) => string;
  attendanceHeading: string;
  attendanceCode: string;
  attendanceLocationFallback: string;
  attendanceNoCode: string;
  openEvent: string;
  /** Booking confirmation */
  bookingSubject: (v: { queue: string }) => string;
  bookingHeading: string;
  bookingWhen: string;
  bookingNoSlot: string;
  bookingTicket: string;
  bookingCode: string;
  openBooking: string;
  /** Operator invitation */
  inviteSubject: (v: { queue: string }) => string;
  inviteHeading: string;
  inviteInvitedBy: (v: { name: string }) => string;
  inviteInvited: string;
  inviteToJoin: string;
  openInvitation: string;
  inviteFooter: string;
  /** Monitor credentials */
  monitorSubject: (v: { queue: string }) => string;
  monitorHeading: string;
  monitorSignInAt: string;
  monitorEmailLabel: string;
  monitorPasswordLabel: string;
  openSignIn: string;
  /** Notification-outbox email wrapper */
  openArrivio: string;
  /** Booking cancelled by the organizer (staff cancel) */
  ticketCancelledTitle: (v: { queue: string }) => string;
  ticketCancelledContent: (v: { queue: string; when: string | null }) => string;
  /** Event date cancelled by the organizer */
  occurrenceCancelledTitle: (v: { event: string }) => string;
  occurrenceCancelledContent: (v: { event: string; when: string | null }) => string;
  /** Waitlist promotion (a spot opened up) */
  promotedTitle: (v: { event: string }) => string;
  promotedContent: (v: { event: string; when: string | null }) => string;
  /** Booking reminder content (push and the email channel share it) */
  reminderTitle: (v: { queue: string; offset: number }) => string;
  reminderContent: (v: { subject: string; time: string; ahead: string }) => string;
  reminderSubjectBooking: (v: { client: string | null }) => string;
  reminderAhead: (v: { count: number }) => string;
  /** Freed-slot offer content */
  freedSlotTitle: (v: { queue: string }) => string;
  freedSlotAuto: (v: { time: string }) => string;
  freedSlotManual: (v: { time: string; windowMinutes: number }) => string;
};

const EN: EmailCopy = {
  emailLinkFallback: "If the button doesn't work, open this link:",
  emailFooter: 'Sent by Arrivio',
  attendanceWhen: 'When:',
  attendanceWhere: 'Where:',
  attendanceSubject: (v) => `Registration confirmed: ${v.event}`,
  attendanceHeading: 'Registration confirmed',
  attendanceCode: 'Check-in code:',
  attendanceLocationFallback: 'Location provided by organizer',
  attendanceNoCode: 'Available from the event confirmation screen',
  openEvent: 'Open event details',
  bookingSubject: (v) => `Booking confirmed: ${v.queue}`,
  bookingHeading: 'Booking confirmed',
  bookingWhen: 'When:',
  bookingNoSlot: 'Right away — no fixed time',
  bookingTicket: 'Ticket:',
  bookingCode: 'Check-in code:',
  openBooking: 'Open your booking',
  inviteSubject: (v) => `You're invited to join ${v.queue} on Arrivio`,
  inviteHeading: 'Operator invitation',
  inviteInvitedBy: (v) => `${v.name} invited you`,
  inviteInvited: 'You were invited',
  inviteToJoin: 'to work in',
  openInvitation: 'Accept the invitation',
  inviteFooter: 'If you did not expect this email, you can ignore it.',
  monitorSubject: (v) => `Turnstile console credentials: ${v.queue}`,
  monitorHeading: 'Turnstile console credentials',
  monitorSignInAt: 'Sign in at the entrance console for',
  monitorEmailLabel: 'Email:',
  monitorPasswordLabel: 'Password:',
  openSignIn: 'Open the sign-in page',
  openArrivio: 'Open Arrivio',
  ticketCancelledTitle: (v) => `Booking cancelled: ${v.queue}`,
  ticketCancelledContent: (v) =>
    `Your booking at ${v.queue}${v.when ? ` for ${v.when}` : ''} was cancelled by the organizer.`,
  occurrenceCancelledTitle: (v) => `Event cancelled: ${v.event}`,
  occurrenceCancelledContent: (v) =>
    `The event "${v.event}"${v.when ? ` on ${v.when}` : ''} was cancelled by the organizer.`,
  promotedTitle: (v) => `You got a spot: ${v.event}`,
  promotedContent: (v) =>
    `A spot opened at "${v.event}"${v.when ? ` on ${v.when}` : ''}. Your place is saved — details are on the event page.`,
  reminderTitle: (v) => `${v.queue} — in ${v.offset} min`,
  reminderContent: (v) => `Time to attend: ${v.subject} is at ${v.time}. ${v.ahead} in the queue.`,
  reminderSubjectBooking: (v) => (v.client ? `booking for ${v.client}` : 'your booking'),
  reminderAhead: (v) => (v.count > 0 ? `${v.count} ahead of you` : 'nobody ahead of you'),
  freedSlotTitle: (v) => `${v.queue} — slot freed`,
  freedSlotAuto: (v) => `A slot at ${v.time} opened and was claimed for you.`,
  freedSlotManual: (v) =>
    `A slot at ${v.time} opened. Claim it before ${v.windowMinutes} minutes pass.`,
};

const ES: EmailCopy = {
  emailLinkFallback: 'Si el botón no funciona, abre este enlace:',
  emailFooter: 'Enviado por Arrivio',
  attendanceWhen: 'Cuándo:',
  attendanceWhere: 'Dónde:',
  attendanceSubject: (v) => `Registro confirmado: ${v.event}`,
  attendanceHeading: 'Registro confirmado',
  attendanceCode: 'Código de check-in:',
  attendanceLocationFallback: 'Ubicación proporcionada por el organizador',
  attendanceNoCode: 'Disponible en la pantalla de confirmación del evento',
  openEvent: 'Abrir detalles del evento',
  bookingSubject: (v) => `Reserva confirmada: ${v.queue}`,
  bookingHeading: 'Reserva confirmada',
  bookingWhen: 'Cuándo:',
  bookingNoSlot: 'De inmediato — sin hora fija',
  bookingTicket: 'Ticket:',
  bookingCode: 'Código de check-in:',
  openBooking: 'Abrir tu reserva',
  inviteSubject: (v) => `Te invitaron a unirte a ${v.queue} en Arrivio`,
  inviteHeading: 'Invitación de operador',
  inviteInvitedBy: (v) => `${v.name} te invitó`,
  inviteInvited: 'Te invitaron',
  inviteToJoin: 'trabajar en',
  openInvitation: 'Aceptar la invitación',
  inviteFooter: 'Si no esperabas este correo, puedes ignorarlo.',
  monitorSubject: (v) => `Credenciales de la consola de torniquete: ${v.queue}`,
  monitorHeading: 'Credenciales de la consola de torniquete',
  monitorSignInAt: 'Inicia sesión en la consola de entrada de',
  monitorEmailLabel: 'Correo:',
  monitorPasswordLabel: 'Contraseña:',
  openSignIn: 'Abrir la página de inicio de sesión',
  openArrivio: 'Abrir Arrivio',
  ticketCancelledTitle: (v) => `Reserva cancelada: ${v.queue}`,
  ticketCancelledContent: (v) =>
    `El organizador canceló tu reserva en ${v.queue}${v.when ? ` para el ${v.when}` : ''}.`,
  occurrenceCancelledTitle: (v) => `Evento cancelado: ${v.event}`,
  occurrenceCancelledContent: (v) =>
    `El organizador canceló el evento «${v.event}»${v.when ? ` del ${v.when}` : ''}.`,
  promotedTitle: (v) => `Conseguiste un lugar: ${v.event}`,
  promotedContent: (v) =>
    `Se liberó un lugar en «${v.event}»${v.when ? ` del ${v.when}` : ''}. Tu lugar está guardado — los detalles están en la página del evento.`,
  reminderTitle: (v) => `${v.queue} — en ${v.offset} min`,
  reminderContent: (v) =>
    `Hora de asistir: ${v.subject} es a las ${v.time}. ${v.ahead} en la cola.`,
  reminderSubjectBooking: (v) => (v.client ? `la reserva de ${v.client}` : 'tu reserva'),
  reminderAhead: (v) => (v.count > 0 ? `${v.count} personas delante de ti` : 'nadie delante de ti'),
  freedSlotTitle: (v) => `${v.queue} — espacio liberado`,
  freedSlotAuto: (v) => `Se liberó un espacio a las ${v.time} y fue reservado para ti.`,
  freedSlotManual: (v) =>
    `Se liberó un espacio a las ${v.time}. Resérvalo antes de que pasen ${v.windowMinutes} minutos.`,
};

const RU: EmailCopy = {
  emailLinkFallback: 'Если кнопка не работает, откройте ссылку:',
  emailFooter: 'Отправлено через Arrivio',
  attendanceWhen: 'Когда:',
  attendanceWhere: 'Где:',
  attendanceSubject: (v) => `Регистрация подтверждена: ${v.event}`,
  attendanceHeading: 'Регистрация подтверждена',
  attendanceCode: 'Код для чекина:',
  attendanceLocationFallback: 'Место сообщит организатор',
  attendanceNoCode: 'Доступен на экране подтверждения события',
  openEvent: 'Открыть страницу события',
  bookingSubject: (v) => `Бронирование подтверждено: ${v.queue}`,
  bookingHeading: 'Бронирование подтверждено',
  bookingWhen: 'Когда:',
  bookingNoSlot: 'В любое время — без фиксированного слота',
  bookingTicket: 'Талон:',
  bookingCode: 'Код для чекина:',
  openBooking: 'Открыть бронирование',
  inviteSubject: (v) => `Вас пригласили в ${v.queue} на Arrivio`,
  inviteHeading: 'Приглашение оператора',
  inviteInvitedBy: (v) => `${v.name} пригласил(а) вас`,
  inviteInvited: 'Вас пригласили',
  inviteToJoin: 'работать в',
  openInvitation: 'Принять приглашение',
  inviteFooter: 'Если вы не ожидали это письмо, просто проигнорируйте его.',
  monitorSubject: (v) => `Данные для консоли турникета: ${v.queue}`,
  monitorHeading: 'Данные для консоли турникета',
  monitorSignInAt: 'Войдите в консоль на входе для',
  monitorEmailLabel: 'Email:',
  monitorPasswordLabel: 'Пароль:',
  openSignIn: 'Открыть страницу входа',
  openArrivio: 'Открыть Arrivio',
  ticketCancelledTitle: (v) => `Бронирование отменено: ${v.queue}`,
  ticketCancelledContent: (v) =>
    `Организатор отменил ваше бронирование в ${v.queue}${v.when ? ` на ${v.when}` : ''}.`,
  occurrenceCancelledTitle: (v) => `Событие отменено: ${v.event}`,
  occurrenceCancelledContent: (v) =>
    `Организатор отменил событие «${v.event}»${v.when ? ` (${v.when})` : ''}.`,
  promotedTitle: (v) => `Вы получили место: ${v.event}`,
  promotedContent: (v) =>
    `На «${v.event}» освободилось место${v.when ? ` (${v.when})` : ''}. Ваше место сохранено — подробности на странице события.`,
  reminderTitle: (v) => `${v.queue} — через ${v.offset} мин`,
  reminderContent: (v) => `Пора идти: ${v.subject} в ${v.time}. ${v.ahead}.`,
  reminderSubjectBooking: (v) => (v.client ? `бронь для ${v.client}` : 'ваша бронь'),
  reminderAhead: (v) => (v.count > 0 ? `перед вами ${v.count} чел.` : 'перед вами никого'),
  freedSlotTitle: (v) => `${v.queue} — слот освободился`,
  freedSlotAuto: (v) => `Слот в ${v.time} освободился и занят за вас.`,
  freedSlotManual: (v) =>
    `Слот в ${v.time} освободился. Заберите его в течение ${v.windowMinutes} минут.`,
};

const HY: EmailCopy = {
  emailLinkFallback: 'Եթե կոճակը չի աշխատում, բացեք այս հղումը․',
  emailFooter: 'Ուղարկված է Arrivio-ի միջոցով',
  attendanceWhen: 'Երբ․',
  attendanceWhere: 'Որտեղ․',
  attendanceSubject: (v) => `Գրանցումը հաստատված է․ ${v.event}`,
  attendanceHeading: 'Գրանցումը հաստատված է',
  attendanceCode: 'Մուտքի կոդ․',
  attendanceLocationFallback: 'Վայրը կհաղորդի կազմակերպիչը',
  attendanceNoCode: 'Հասանելի է միջոցառման հաստատման էկրանին',
  openEvent: 'Բացել միջոցառումը',
  bookingSubject: (v) => `Ամրագրումը հաստատված է․ ${v.queue}`,
  bookingHeading: 'Ամրագրումը հաստատված է',
  bookingWhen: 'Երբ․',
  bookingNoSlot: 'Ամեն ժամ — առանց ֆիքսված ժամանակի',
  bookingTicket: 'Տոմս․',
  bookingCode: 'Մուտքի կոդ․',
  openBooking: 'Բացել ամրագրումը',
  inviteSubject: (v) => `Հրավեր եք ստացել ${v.queue}՝ Arrivio-ում`,
  inviteHeading: 'Օպերատորի հրավեր',
  inviteInvitedBy: (v) => `${v.name}-ը հրավիրեց ձեզ`,
  inviteInvited: 'Դուք հրավիրված եք',
  inviteToJoin: 'աշխատել',
  openInvitation: 'Ընդունել հրավերը',
  inviteFooter: 'Եթե չէիք սպասում այս նամակին, կարող եք անտեսել։',
  monitorSubject: (v) => `Տուրնիկետի կոնսոլի տվյալներ․ ${v.queue}`,
  monitorHeading: 'Տուրնիկետի կոնսոլի տվյալներ',
  monitorSignInAt: 'Մուտք գործեք մուտքի կոնսոլ՝',
  monitorEmailLabel: 'Էլ․ հասցե․',
  monitorPasswordLabel: 'Գաղտնաբառ․',
  openSignIn: 'Բացել մուտքի էջը',
  openArrivio: 'Բացել Arrivio-ը',
  ticketCancelledTitle: (v) => `Ամրագրումը չեղարկված է․ ${v.queue}`,
  ticketCancelledContent: (v) =>
    `Կազմակերպիչը չեղարկեց ձեր ամրագրումը ${v.queue}${v.when ? `՝ ${v.when}-ի համար` : ''}։`,
  occurrenceCancelledTitle: (v) => `Միջոցառումը չեղարկված է․ ${v.event}`,
  occurrenceCancelledContent: (v) =>
    `Կազմակերպիչը չեղարկեց «${v.event}» միջոցառումը${v.when ? ` (${v.when})` : ''}։`,
  promotedTitle: (v) => `Տեղ եք ստացել․ ${v.event}`,
  promotedContent: (v) =>
    `«${v.event}»-ում ազատվեց տեղ${v.when ? ` (${v.when})` : ''}։ Ձեր տեղը պահպանված է — մանրամասները միջոցառման էջում։`,
  reminderTitle: (v) => `${v.queue} — ${v.offset} րոպեից`,
  reminderContent: (v) => `Ժամանակն է գնալուն ${v.subject}՝ ${v.time}-ին։ ${v.ahead}։`,
  reminderSubjectBooking: (v) => (v.client ? `${v.client}-ի ամրագրումը` : 'ձեր ամրագրումը'),
  reminderAhead: (v) => (v.count > 0 ? `առջևում ${v.count} մարդ` : 'առջևում ոչ ոք'),
  freedSlotTitle: (v) => `${v.queue} — տեղ ազատվեց`,
  freedSlotAuto: (v) => `${v.time}-ին ազատվեց տեղ և զբաղեցվեց ձեր համար։`,
  freedSlotManual: (v) => `${v.time}-ին ազատվեց տեղ։ Վերցրեք ${v.windowMinutes} րոպեի ընթացքում։`,
};

const DICTIONARIES: Record<string, EmailCopy> = { en: EN, es: ES, ru: RU, hy: HY };

/**
 * Normalize a stored/requested locale to a dictionary key: lowercase, primary
 * subtag only (`en-US` → `en`). Unknown values resolve to English.
 */
export function normalizeEmailLocale(locale: string | null | undefined): string {
  const value = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (!value) return 'en';
  const primary = value.split(/[-_]/)[0];
  return Object.hasOwn(DICTIONARIES, primary) ? primary : 'en';
}

/** Copy for a locale (English for anything unknown or unset). */
export function emailCopy(locale: string | null | undefined): EmailCopy {
  return DICTIONARIES[normalizeEmailLocale(locale)] ?? EN;
}
