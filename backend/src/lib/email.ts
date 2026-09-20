import { config } from '../config';

type AttendanceConfirmationInput = {
  to: string | null;
  eventName: string;
  organizationName: string;
  startsAt: string;
  endsAt: string;
  location: string;
  recoveryCode?: string;
  eventUrl: string;
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;',
      })[character] ?? character,
  );
}

export async function sendAttendanceConfirmation(
  input: AttendanceConfirmationInput,
): Promise<void> {
  if (!input.to || config.email.provider !== 'resend' || !config.email.resendApiKey) return;

  const date = new Date(input.startsAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const end = new Date(input.endsAt).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const eventName = escapeHtml(input.eventName);
  const organizationName = escapeHtml(input.organizationName);
  const location = escapeHtml(input.location || 'Location provided by organizer');
  const eventUrl = escapeHtml(input.eventUrl);
  const recoveryCode = input.recoveryCode
    ? escapeHtml(input.recoveryCode)
    : 'Available from event confirmation screen';

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.email.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: config.email.from,
      to: [input.to],
      subject: `Registration confirmed: ${input.eventName}`,
      html: `
        <h2>Registration confirmed</h2>
        <p><strong>${eventName}</strong><br>${organizationName}</p>
        <p>${escapeHtml(date)} - ${escapeHtml(end)}<br>${location}</p>
        <p>Recovery code: <strong>${recoveryCode}</strong></p>
        <p><a href="${eventUrl}">Open event details</a></p>
      `,
    }),
  });

  if (!response.ok) {
    console.error(`Attendance confirmation email failed (HTTP ${response.status})`);
  }
}
