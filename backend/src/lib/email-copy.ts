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
  eventFallback: string;
  openEvent: string;
  /** Booking confirmation */
  bookingSubject: (v: { queue: string }) => string;
  bookingHeading: string;
  bookingWhen: string;
  bookingNoSlot: string;
  bookingTicket: string;
  bookingCode: string;
  queueFallback: string;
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
  openApp: string;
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
  /** Password reset */
  passwordResetSubject: string;
  passwordResetHeading: string;
  passwordResetBody: string;
  passwordResetExpiry: string;
  resetPassword: string;
  /** Password changed */
  passwordChangedSubject: string;
  passwordChangedHeading: string;
  passwordChangedBody: string;
  passwordChangedIgnore: string;
  /** Account deleted */
  accountDeletedSubject: string;
  accountDeletedHeading: string;
  accountDeletedBody: string;
  accountDeletedPaid: string;
  accountDeletedContact: string;
};

const EN: EmailCopy = {
  emailLinkFallback: "If the button doesn't work, open this link:",
  emailFooter: 'Sent by attnd.io',
  attendanceWhen: 'When:',
  attendanceWhere: 'Where:',
  attendanceSubject: (v) => `Registration confirmed: ${v.event}`,
  attendanceHeading: 'Registration confirmed',
  attendanceCode: 'Check-in code:',
  attendanceLocationFallback: 'Location provided by organizer',
  attendanceNoCode: 'Available from the event confirmation screen',
  eventFallback: 'Event',
  openEvent: 'Open event details',
  bookingSubject: (v) => `Booking confirmed: ${v.queue}`,
  bookingHeading: 'Booking confirmed',
  bookingWhen: 'When:',
  bookingNoSlot: 'Right away — no fixed time',
  bookingTicket: 'Ticket:',
  bookingCode: 'Check-in code:',
  queueFallback: 'Queue',
  openBooking: 'Open your booking',
  inviteSubject: (v) => `You're invited to join ${v.queue} on attnd.io`,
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
  openApp: 'Open attnd.io',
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
  passwordResetSubject: 'Reset your attnd.io password',
  passwordResetHeading: 'Reset your password',
  passwordResetBody:
    'We received a request to reset the password for your attnd.io account. Choose a new password using the button below.',
  passwordResetExpiry:
    'This link expires in 60 minutes and can be used once. If you did not request it, ignore this email — your password will not change.',
  resetPassword: 'Choose a new password',
  passwordChangedSubject: 'Your attnd.io password was changed',
  passwordChangedHeading: 'Password changed',
  passwordChangedBody:
    'Your attnd.io password was changed. Other API sessions were invalidated.',
  passwordChangedIgnore:
    'If you did not make this change, reset your password immediately and contact support.',
  accountDeletedSubject: 'Your attnd.io account was deleted',
  accountDeletedHeading: 'Account deleted',
  accountDeletedBody:
    'Your attnd.io account and its profile were deleted. Bookings you made with organizers are kept by those organizers as described in the Privacy Policy.',
  accountDeletedPaid:
    'Any paid subscription period ends immediately and is not refunded.',
  accountDeletedContact:
    'If you did not ask for this deletion, contact support immediately.',
};

const ES: EmailCopy = {
  emailLinkFallback: 'Si el botón no funciona, abre este enlace:',
  emailFooter: 'Enviado por attnd.io',
  attendanceWhen: 'Cuándo:',
  attendanceWhere: 'Dónde:',
  attendanceSubject: (v) => `Registro confirmado: ${v.event}`,
  attendanceHeading: 'Registro confirmado',
  attendanceCode: 'Código de check-in:',
  attendanceLocationFallback: 'Ubicación proporcionada por el organizador',
  attendanceNoCode: 'Disponible en la pantalla de confirmación del evento',
  eventFallback: 'Evento',
  openEvent: 'Abrir detalles del evento',
  bookingSubject: (v) => `Reserva confirmada: ${v.queue}`,
  bookingHeading: 'Reserva confirmada',
  bookingWhen: 'Cuándo:',
  bookingNoSlot: 'De inmediato — sin hora fija',
  bookingTicket: 'Ticket:',
  bookingCode: 'Código de check-in:',
  queueFallback: 'Cola',
  openBooking: 'Abrir tu reserva',
  inviteSubject: (v) => `Te invitaron a unirte a ${v.queue} en attnd.io`,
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
  openApp: 'Abrir attnd.io',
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
  reminderAhead: (v) =>
    v.count > 0
      ? v.count === 1
        ? '1 persona delante de ti'
        : `${v.count} personas delante de ti`
      : 'nadie delante de ti',
  freedSlotTitle: (v) => `${v.queue} — espacio liberado`,
  freedSlotAuto: (v) => `Se liberó un espacio a las ${v.time} y fue reservado para ti.`,
  freedSlotManual: (v) =>
    `Se liberó un espacio a las ${v.time}. Resérvalo antes de que pasen ${v.windowMinutes} minutos.`,
  passwordResetSubject: 'Restablece tu contraseña de attnd.io',
  passwordResetHeading: 'Restablece tu contraseña',
  passwordResetBody:
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de attnd.io. Elige una nueva contraseña con el botón de abajo.',
  passwordResetExpiry:
    'Este enlace caduca en 60 minutos y solo se puede usar una vez. Si no lo solicitaste, ignora este correo: tu contraseña no cambiará.',
  resetPassword: 'Elegir una nueva contraseña',
  passwordChangedSubject: 'Tu contraseña de attnd.io cambió',
  passwordChangedHeading: 'Contraseña cambiada',
  passwordChangedBody:
    'Tu contraseña de attnd.io cambió. Se invalidaron las demás sesiones de la API.',
  passwordChangedIgnore:
    'Si no hiciste este cambio, restablece tu contraseña de inmediato y contacta con soporte.',
  accountDeletedSubject: 'Tu cuenta de attnd.io fue eliminada',
  accountDeletedHeading: 'Cuenta eliminada',
  accountDeletedBody:
    'Tu cuenta de attnd.io y su perfil fueron eliminados. Los organizadores conservan las reservas que hiciste con ellos, como se describe en la Política de Privacidad.',
  accountDeletedPaid:
    'Cualquier período de suscripción de pago termina de inmediato y no se reembolsa.',
  accountDeletedContact:
    'Si no pediste esta eliminación, contacta con soporte de inmediato.',
};

const RU: EmailCopy = {
  emailLinkFallback: 'Если кнопка не работает, откройте ссылку:',
  emailFooter: 'Отправлено через attnd.io',
  attendanceWhen: 'Когда:',
  attendanceWhere: 'Где:',
  attendanceSubject: (v) => `Регистрация подтверждена: ${v.event}`,
  attendanceHeading: 'Регистрация подтверждена',
  attendanceCode: 'Код для чекина:',
  attendanceLocationFallback: 'Место сообщит организатор',
  attendanceNoCode: 'Доступен на экране подтверждения события',
  eventFallback: 'Событие',
  openEvent: 'Открыть страницу события',
  bookingSubject: (v) => `Бронирование подтверждено: ${v.queue}`,
  bookingHeading: 'Бронирование подтверждено',
  bookingWhen: 'Когда:',
  bookingNoSlot: 'Сразу — без фиксированного времени',
  bookingTicket: 'Талон:',
  bookingCode: 'Код для чекина:',
  queueFallback: 'Очередь',
  openBooking: 'Открыть бронирование',
  inviteSubject: (v) => `Вас пригласили в ${v.queue} на attnd.io`,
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
  openApp: 'Открыть attnd.io',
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
  passwordResetSubject: 'Сброс пароля attnd.io',
  passwordResetHeading: 'Сброс пароля',
  passwordResetBody:
    'Мы получили запрос на сброс пароля для вашей учётной записи attnd.io. Выберите новый пароль по кнопке ниже.',
  passwordResetExpiry:
    'Ссылка действует 60 минут и может быть использована один раз. Если вы не запрашивали сброс, просто проигнорируйте письмо — пароль не изменится.',
  resetPassword: 'Выбрать новый пароль',
  passwordChangedSubject: 'Пароль attnd.io изменён',
  passwordChangedHeading: 'Пароль изменён',
  passwordChangedBody:
    'Пароль attnd.io изменён. Остальные сеансы API аннулированы.',
  passwordChangedIgnore:
    'Если это были не вы, немедленно сбросьте пароль и свяжитесь с поддержкой.',
  accountDeletedSubject: 'Ваша учётная запись attnd.io удалена',
  accountDeletedHeading: 'Учётная запись удалена',
  accountDeletedBody:
    'Ваша учётная запись attnd.io и профиль удалены. Организаторы сохраняют сделанные вами бронирования, как описано в Политике конфиденциальности.',
  accountDeletedPaid:
    'Оплаченный период подписки заканчивается сразу и не возвращается.',
  accountDeletedContact:
    'Если вы не запрашивали удаление, немедленно свяжитесь с поддержкой.',
};

const HY: EmailCopy = {
  emailLinkFallback: 'Եթե կոճակը չի աշխատում, բացեք այս հղումը․',
  emailFooter: 'Ուղարկված է attnd.io-ի միջոցով',
  attendanceWhen: 'Երբ․',
  attendanceWhere: 'Որտեղ․',
  attendanceSubject: (v) => `Գրանցումը հաստատված է․ ${v.event}`,
  attendanceHeading: 'Գրանցումը հաստատված է',
  attendanceCode: 'Մուտքի կոդ․',
  attendanceLocationFallback: 'Վայրը կհաղորդի կազմակերպիչը',
  attendanceNoCode: 'Հասանելի է միջոցառման հաստատման էկրանին',
  eventFallback: 'Միջոցառում',
  openEvent: 'Բացել միջոցառումը',
  bookingSubject: (v) => `Ամրագրումը հաստատված է․ ${v.queue}`,
  bookingHeading: 'Ամրագրումը հաստատված է',
  bookingWhen: 'Երբ․',
  bookingNoSlot: 'Անմիջապես — առանց ֆիքսված ժամի',
  bookingTicket: 'Տոմս․',
  bookingCode: 'Մուտքի կոդ․',
  queueFallback: 'Հերթ',
  openBooking: 'Բացել ամրագրումը',
  inviteSubject: (v) => `Հրավեր եք ստացել ${v.queue}՝ attnd.io-ում`,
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
  openApp: 'Բացել attnd.io-ը',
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
  reminderContent: (v) => `Ժամանակն է գնալու. ${v.subject}՝ ${v.time}-ին։ ${v.ahead}։`,
  reminderSubjectBooking: (v) => (v.client ? `${v.client}-ի ամրագրումը` : 'ձեր ամրագրումը'),
  reminderAhead: (v) => (v.count > 0 ? `առջևում ${v.count} մարդ` : 'առջևում ոչ ոք'),
  freedSlotTitle: (v) => `${v.queue} — տեղ ազատվեց`,
  freedSlotAuto: (v) => `${v.time}-ին ազատվեց տեղ և զբաղեցվեց ձեր համար։`,
  freedSlotManual: (v) => `${v.time}-ին ազատվեց տեղ։ Վերցրեք ${v.windowMinutes} րոպեի ընթացքում։`,
  passwordResetSubject: 'Վերականգնեք attnd.io-ի գաղտնաբառը',
  passwordResetHeading: 'Գաղտնաբառի վերականգնում',
  passwordResetBody:
    'Մենք ստացել ենք ձեր attnd.io հաշվի գաղտնաբառը վերականգնելու հարցում։ Նոր գաղտնաբառ ընտրեք ստորև նշված կոճակով։',
  passwordResetExpiry:
    'Հղումը գործում է 60 րոպե և օգտագործվում է մեկ անգամ։ Եթե դուք չեք հարցում ուղարկել, անտեսեք այս նամակը՝ գաղտնաբառը չի փոխվի։',
  resetPassword: 'Ընտրել նոր գաղտնաբառ',
  passwordChangedSubject: 'Ձեր attnd.io գաղտնաբառը փոխվել է',
  passwordChangedHeading: 'Գաղտնաբառը փոխվեց',
  passwordChangedBody:
    'Ձեր attnd.io գաղտնաբառը փոխվել է։ API-ի մյուս նստաշրջանները չեղարկվել են։',
  passwordChangedIgnore:
    'Եթե այս փոփոխությունը դուք չեք կատարել, անմիջապես վերականգնեք գաղտնաբառը և դիմեք աջակցությանը։',
  accountDeletedSubject: 'Ձեր attnd.io հաշիվը ջնջվել է',
  accountDeletedHeading: 'Հաշիվը ջնջված է',
  accountDeletedBody:
    'Ձեր attnd.io հաշիվը և պրոֆիլը ջնջվել են։ Կազմակերպիչները պահպանում են ձեր կատարած ամրագրումները՝ ինչպես նկարագրված է Գաղտնիության քաղաքականությունում։',
  accountDeletedPaid:
    'Վճարովի բաժանորդագրության ցանկացած ժամկետ ավարտվում է անմիջապես և չի վերադարձվում։',
  accountDeletedContact:
    'Եթե այս ջնջումը դուք չեք խնդրել, անմիջապես դիմեք աջակցությանը։',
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
