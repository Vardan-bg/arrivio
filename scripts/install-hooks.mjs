import { execSync } from 'node:child_process';

// Point git at the committed hooks so the checks run for humans and agents
// alike. Harmless (and skipped) when this is not a git checkout.
try {
  execSync('git config core.hooksPath .githooks', { stdio: 'ignore' });
  console.log('git hooks enabled (.githooks)');
} catch {
  // not a git checkout — nothing to install
}
