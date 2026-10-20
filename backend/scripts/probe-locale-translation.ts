/** Opt-in real-provider regression probe. No DB writes, jobs or publishing. */
import { translateLocaleFile } from '../src/lib/locale-translation';
import { resolveTextTranslators } from '../src/lib/textTranslate';
import { flattenLocale, placeholdersMatch, readEnglishLocale } from '../src/lib/translate';

async function main() {
  if (!process.argv.includes('--live'))
    throw new Error('Pass --live to call configured translation providers');
  const en = readEnglishLocale();
  const source = {
    role: { ownerHint: (en.role as Record<string, string>).ownerHint },
    admin: {
      fieldCode: (en.admin as Record<string, string>).fieldCode,
      useAiHint: (en.admin as Record<string, string>).useAiHint,
      languageAvailabilityHint: (en.admin as Record<string, string>).languageAvailabilityHint,
    },
    indexing: 'Search indexing is disabled.',
    minutes: 'Wait {{minutes}} minutes.',
    limit: 'Limit: {{limit}}',
    active: '{{active}} active / {{total}} total',
    pro: 'Clients are part of the Pro plan',
    premium: 'Upgrade to Premium',
  };
  let failed = false;
  for (const [locale, name] of [
    ['zh-CN', 'Chinese'],
    ['hi', 'Hindi'],
    ['ar', 'Arabic'],
  ]) {
    const started = Date.now();
    try {
      const result = await translateLocaleFile(source, locale, name, true);
      if (!result.file.role || !result.file.admin) throw new Error('missing required keys');
      console.log(
        JSON.stringify({
          engine: 'ai',
          locale,
          provider: result.provider,
          status: 'passed',
          ms: Date.now() - started,
        }),
      );
    } catch (error) {
      failed = true;
      console.log(
        JSON.stringify({
          engine: 'ai',
          locale,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
    // Exact production copy catches engine quirks that synthetic "Step {{x}}"
    // probes missed. Include the placeholder families seen in the failed job.
    const strings = [
      ...new Set(
        ['minutes', 'limit', 'active', 'total'].flatMap((token) =>
          flattenLocale(en)
            .filter((leaf) => leaf.value.includes(`{{${token}}}`))
            .slice(0, 2)
            .map((leaf) => leaf.value),
        ),
      ),
    ];
    for (const translator of resolveTextTranslators()) {
      try {
        const values = await translator.translate(strings, 'en', locale);
        if (
          values.length !== strings.length ||
          values.some((value, i) => !placeholdersMatch(strings[i], value))
        )
          throw new Error('placeholder mismatch');
        console.log(
          JSON.stringify({
            engine: translator.id,
            locale,
            status: 'passed',
            strings: values.length,
          }),
        );
      } catch (error) {
        failed = true;
        console.log(
          JSON.stringify({
            engine: translator.id,
            locale,
            status: 'failed',
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
  }
  if (failed) process.exitCode = 1;
}
void main();
