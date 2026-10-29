import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';

export function supportDevWarnings(env) {
  const warnings = [];
  if (!env.CRISP_WEBSITE_ID)
    warnings.push(
      'CRISP_WEBSITE_ID is missing: signed-in chat identity will return 503. Configure backend/.env.local.',
    );
  if (['pilot', 'live'].includes(env.CRISP_BOT_MODE)) {
    const missing = ['CRISP_TOKEN_IDENTIFIER', 'CRISP_TOKEN_KEY'].filter((key) => !env[key]);
    for (const key of ['CRISP_WEBHOOK_KEY', 'CRISP_BOT_ENCRYPTION_KEY']) {
      if ((env[key] || '').length < 32) missing.push(key);
    }
    if (missing.length)
      warnings.push(
        `Crisp bot configuration is incomplete: ${missing.join(', ')}. Language/context endpoints will return 503.`,
      );
    warnings.push(
      'Local bot replies need a public HTTPS webhook to the current backend. If using ngrok, start a webhook-only relay and tunnel with request inspection disabled; verify the Website Hook URL in Crisp. See docs/SUPPORT_CHAT.md.',
    );
  } else {
    warnings.push(
      'Crisp bot mode is off: language/context endpoints are unavailable; human chat can still use the configured workspace.',
    );
  }
  return warnings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const { parse } = createRequire(resolve(root, 'backend/package.json'))('dotenv');
  const read = (path) => (existsSync(path) ? parse(readFileSync(path)) : {});
  const env = {
    ...read(resolve(root, 'backend/.env')),
    ...process.env,
    ...read(resolve(root, 'backend/.env.local')),
  };
  for (const warning of supportDevWarnings(env)) console.warn(`[support dev] ${warning}`);
}
