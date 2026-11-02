import { attendanceEmbedSnippet, attendanceEmbedUrl } from '@/lib/attendance-embed';

describe('attendance embed', () => {
  const id = '11111111-1111-4111-8111-111111111111';

  it('builds a locale-prefixed embed URL with an encoded event id', () => {
    expect(attendanceEmbedUrl(id, 'es')).toContain(`/es/embed/event?eventId=${id}`);
    expect(attendanceEmbedUrl('a b', 'en')).toContain('eventId=a%20b');
  });

  it('returns a responsive iframe snippet with the configured site origin', () => {
    const snippet = attendanceEmbedSnippet(id, 'en', 'Workshop registration');
    expect(snippet.startsWith('<iframe ')).toBe(true);
    expect(snippet).toContain('title="Workshop registration"');
    expect(snippet).toContain('height="640"');
    expect(snippet).toContain('max-width:720px');
    expect(snippet).toContain('/en/embed/event?eventId=');
  });
});
