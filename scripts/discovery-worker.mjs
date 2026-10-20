import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { auditExport } from './audit-discoverability.mjs';

const api = process.env.DISCOVERY_API_URL?.replace(/\/$/, '');
const token = process.env.DISCOVERY_WORKER_TOKEN;
const project = process.env.CLOUDFLARE_PAGES_PROJECT;

async function request(action, body = {}) {
  const response = await fetch(`${api}/api/internal/discoverability/${action}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`discovery_${action}_failed_${response.status}`);
  return response.json();
}

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) throw new Error('discovery_command_failed');
}

async function main() {
  const args = process.argv.slice(2);
  if (!api || !token) {
    console.log('Discovery publication: not configured. See docs/DEPLOYMENT.md.');
    if (args.includes('--require-config')) process.exitCode = 1;
    return;
  }
  const endpoint = new URL(api);
  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    !['https:', 'http:'].includes(endpoint.protocol)
  )
    throw new Error('invalid_discovery_api_origin');
  const resume = args.includes('--resume') || args.includes('--fail');
  const saved =
    resume && existsSync('.tmp/discovery-claim.json')
      ? JSON.parse(readFileSync('.tmp/discovery-claim.json', 'utf8'))
      : null;
  if (args.includes('--fail')) {
    if (saved) await request('fail', { id: saved.id });
    return;
  }
  // Even with no changes, process retries of earlier notification batches.
  await request('notify');
  const publication =
    saved ??
    (
      await request('claim', {
        reconcile: true,
        force: process.env.DISCOVERY_FORCE_PUBLISH === 'true',
      })
    ).publication;
  if (!publication) {
    console.log('Discovery publication: no pending changes.');
    return;
  }
  if (!/^[a-f0-9-]{36}$/i.test(publication.id)) throw new Error('invalid_publication_id');
  mkdirSync('.tmp', { recursive: true });
  if (args.includes('--claim-only')) {
    writeFileSync('.tmp/discovery-claim.json', JSON.stringify(publication));
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `publication_id=${publication.id}\n`);
    console.log(`Discovery publication claimed: ${publication.id}`);
    return;
  }
  try {
    if (!project || !/^[a-z0-9-]+$/.test(project)) throw new Error('invalid_cloudflare_project');
    run('npm', ['run', 'build:web'], { ...process.env, DISCOVERY_PUBLICATION_ID: publication.id });
    const audit = auditExport('dist');
    writeFileSync('.tmp/discoverability-audit.json', JSON.stringify(audit, null, 2));
    if (audit.issues.length || audit.files > 20_000 || audit.largestFileBytes > 25 * 1024 * 1024)
      throw new Error('discovery_artifact_checks_failed');
    run('npx', [
      '--yes',
      'wrangler@4',
      'pages',
      'deploy',
      'dist',
      '--project-name',
      project,
      '--branch',
      'main',
    ]);
    await request('complete', { id: publication.id });
    await request('notify');
    console.log(`Discovery publication verified: ${publication.id}`);
  } catch (error) {
    await request('fail', { id: publication.id }).catch(() => {});
    throw error;
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error && /^discovery_|^invalid_/.test(error.message)
      ? error.message
      : 'discovery_worker_failed',
  );
  process.exitCode = 1;
});
