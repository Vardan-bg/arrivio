import { emailCopy, normalizeEmailLocale } from './email-copy';
import { EMAIL_LOGO_CID } from './email-logo';

type Detail = { label?: string; value: string; secondary?: string | null };
type Code = { label: string; value: string };
type EmailLayout = {
  locale?: string | null;
  heading: string;
  /** Inbox preview must never contain passwords, recovery codes or private URLs. */
  preview: string;
  paragraphs?: string[];
  details?: Detail[];
  codes?: Code[];
  action?: { url: string; label: string };
  note?: string;
};

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character] ??
      character,
  );
}

function paragraph(value: string): string {
  return escapeHtml(value).replace(/\r\n?|\n/g, '<br>');
}

/** Only web destinations become links. Escape attributes after validating the scheme. */
function safeWebUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** Shared, dependency-free email chrome. Every dynamic value is plain text, never raw HTML. */
export function renderEmail(layout: EmailLayout): { html: string; text: string } {
  const locale = normalizeEmailLocale(layout.locale);
  const copy = emailCopy(locale);
  const { heading, preview, paragraphs = [], details = [], codes = [], note } = layout;
  const url = layout.action ? safeWebUrl(layout.action.url) : null;
  const action = layout.action && url ? { ...layout.action, url } : null;
  const text = [
    'attnd.io',
    heading,
    ...paragraphs,
    ...details.map((detail) =>
      [detail.label, detail.value, detail.secondary].filter(Boolean).join('\n'),
    ),
    ...codes.map((code) => `${code.label}\n${code.value}`),
    action ? `${action.label}\n${action.url}` : '',
    note,
    copy.emailFooter,
  ]
    .filter(Boolean)
    .join('\n\n');

  // Tables, explicit HTML widths and inline styles keep the basic layout usable
  // in Outlook/Gmail without external CSS, images, fonts, JavaScript or flexbox.
  const html = `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;width:100%;background-color:#f3f6fa;color:#182230;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preview)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f3f6fa">
    <tr><td align="center" style="padding:32px 12px;">
      <!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:560px;border:1px solid #e2e8f0;border-radius:20px;">
        <tr><td style="padding:30px 24px 24px;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;">
            <tr>
              <td style="padding:0 10px 0 0;vertical-align:middle;">
                <img src="cid:${EMAIL_LOGO_CID}" width="38" height="37" alt="attnd.io" style="display:block;width:38px;height:37px;border:0;outline:none;text-decoration:none;">
              </td>
              <td style="vertical-align:middle;">
                <span style="color:#16836c;font-size:25px;line-height:1.2;font-weight:700;letter-spacing:-1px;">attnd.io</span>
              </td>
            </tr>
          </table>
          <h1 style="margin:0 0 24px;color:#182230;font-size:27px;line-height:1.3;font-weight:700;">${escapeHtml(heading)}</h1>
          ${paragraphs.map((value) => `<p style="margin:0 0 24px;color:#526174;font-size:16px;line-height:1.7;">${paragraph(value)}</p>`).join('\n')}
          ${
            details.length
              ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f5f7fb" style="width:100%;table-layout:fixed;border:1px solid #e8edf4;border-radius:12px;margin-bottom:24px;">
            ${details
              .map(
                (
                  detail,
                ) => `<tr><td style="padding:16px 20px;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-word;">
              ${detail.label ? `<p style="margin:0 0 5px;color:#526174;font-size:13px;line-height:1.5;">${escapeHtml(detail.label)}</p>` : ''}
              <p style="margin:0;color:#182230;font-size:17px;line-height:1.6;font-weight:700;">${paragraph(detail.value)}</p>
              ${detail.secondary ? `<p style="margin:5px 0 0;color:#526174;font-size:14px;line-height:1.6;">${paragraph(detail.secondary)}</p>` : ''}
            </td></tr>`,
              )
              .join('\n')}
          </table>`
              : ''
          }
          ${codes
            .map(
              (
                code,
              ) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eff6ff" style="width:100%;table-layout:fixed;border:1px dashed #93b4ec;border-radius:12px;margin-bottom:24px;">
            <tr><td style="padding:18px 20px;">
              <p style="margin:0 0 8px;color:#526174;font-size:13px;line-height:1.5;">${escapeHtml(code.label)}</p>
              <p dir="ltr" style="margin:0;color:#182230;font-family:Consolas,'Courier New',monospace;font-size:24px;line-height:1.5;font-weight:700;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-all;">${escapeHtml(code.value)}</p>
            </td></tr>
          </table>`,
            )
            .join('\n')}
          ${
            action
              ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="max-width:100%;">
            <tr><td align="center" bgcolor="#2563eb" style="border-radius:10px;mso-padding-alt:15px 22px;">
              <a href="${escapeHtml(action.url)}" style="display:inline-block;box-sizing:border-box;padding:15px 22px;border:1px solid #2563eb;border-radius:10px;color:#ffffff;font-size:15px;line-height:1.5;font-weight:700;text-decoration:none;">${escapeHtml(action.label)}</a>
            </td></tr>
          </table>
          <p style="margin:22px 0 0;color:#64748b;font-size:12px;line-height:1.8;">
            ${escapeHtml(copy.emailLinkFallback)}<br>
            <a href="${escapeHtml(action.url)}" style="color:#1d4ed8;text-decoration:underline;overflow-wrap:anywhere;word-wrap:break-word;word-break:break-all;">${escapeHtml(action.url)}</a>
          </p>`
              : ''
          }
          ${note ? `<p style="margin:22px 0 0;color:#64748b;font-size:12px;line-height:1.8;">${paragraph(note)}</p>` : ''}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
      <p style="margin:20px 0 0;color:#64748b;font-size:12px;line-height:1.7;">${escapeHtml(copy.emailFooter)}</p>
    </td></tr>
  </table>
</body>
</html>`;
  return { html, text };
}
