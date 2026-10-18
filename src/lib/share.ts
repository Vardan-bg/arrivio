export type ShareTarget = {
  key: string;
  label: string;
  href: string;
  icon?: 'chat' | 'send' | 'mail';
};

export type ShareInput = {
  /** Canonical page URL to share. */
  url: string;
  /** Page title (also the email subject). */
  title: string;
  description?: string | null;
  /** Localized "Email" label — the only network name that is translated. */
  emailLabel: string;
};

function blocks(...parts: (string | null | undefined)[]): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter((part) => part.length > 0)
    .join('\n\n');
}

/**
 * Build the per-network share-intent URLs. Each network honours a different
 * subset of fields, so only the supported ones are sent; the rest of the
 * preview (description and image) comes from the page's Open Graph tags:
 * - X: `text` + `url` — description/image are rendered by the Twitter card.
 * - Facebook: `u` only — the sharer ignores title/description params.
 * - WhatsApp / Telegram: message text (title + description) beside the link.
 * - Email: `subject` + `body`.
 * No web share intent accepts an image URL, so the image travels as `og:image`.
 */
export function shareTargets({ url, title, description, emailLabel }: ShareInput): ShareTarget[] {
  const e = encodeURIComponent;
  return [
    { key: 'x', label: 'X', href: `https://twitter.com/intent/tweet?url=${e(url)}&text=${e(title)}` },
    {
      key: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/?text=${e(blocks(title, description, url))}`,
      icon: 'chat',
    },
    {
      key: 'telegram',
      label: 'Telegram',
      href: `https://t.me/share/url?url=${e(url)}&text=${e(blocks(title, description))}`,
      icon: 'send',
    },
    {
      key: 'email',
      label: emailLabel,
      href: `mailto:?subject=${e(title)}&body=${e(blocks(description, url))}`,
      icon: 'mail',
    },
  ];
}
