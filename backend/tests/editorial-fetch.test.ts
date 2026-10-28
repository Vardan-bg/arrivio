import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { robotsAllows } from '../src/lib/editorial-fetch';

const origin = 'https://town.example';
const policy = (rules: string) => `User-agent: *\n${rules}`;

describe('editorial robots policy', () => {
  it('keeps prefix rules, longest matching rules and Allow ties', () => {
    const robots = policy(
      'Disallow: /private\nAllow: /private/public\nDisallow: /private/public/hidden',
    );
    expect(robotsAllows(robots, origin + '/public')).toBe(true);
    expect(robotsAllows(robots, origin + '/private-extra')).toBe(false);
    expect(robotsAllows(robots, origin + '/private/public/info')).toBe(true);
    expect(robotsAllows(robots, origin + '/private/public/hidden')).toBe(false);
    for (const rules of ['Allow: /same\nDisallow: /same', 'Disallow: /same\nAllow: /same'])
      expect(robotsAllows(policy(rules), origin + '/same')).toBe(true);
  });

  it('matches wildcards and terminal anchors without treating punctuation as regex', () => {
    const robots = policy(
      'Disallow: /events/*/draft$\nDisallow: /report(1).json$\nDisallow: /*?secret=*',
    );
    expect(robotsAllows(robots, origin + '/events/2027/draft')).toBe(false);
    expect(robotsAllows(robots, origin + '/events/2027/draft/more')).toBe(true);
    expect(robotsAllows(robots, origin + '/events/draft')).toBe(true);
    expect(robotsAllows(robots, origin + '/report(1).json')).toBe(false);
    expect(robotsAllows(robots, origin + '/report1xjson')).toBe(true);
    expect(robotsAllows(robots, origin + '/events?secret=value')).toBe(false);
    expect(robotsAllows(policy('Disallow: /archive$'), origin + '/archive?year=2027')).toBe(true);
    expect(robotsAllows(policy('Disallow: /*$'), origin + '/anything')).toBe(false);
  });

  it('preserves matching bot groups and ignores an empty agent instead of overriding the wildcard', () => {
    const specific = 'User-agent: *\nDisallow: /\nUser-agent: attnd.io-EditorialBot\nAllow: /';
    expect(robotsAllows(specific, origin + '/events')).toBe(true);
    expect(
      robotsAllows('User-agent:\nAllow: /\nUser-agent: *\nDisallow: /private', origin + '/private'),
    ).toBe(false);
    expect(robotsAllows(policy('Disallow:'), origin + '/events')).toBe(true);
  });

  it('finishes adversarial repeated-wildcard rules without blocking the test runner', async () => {
    // A worker deadline makes reintroducing a backtracking regex a test failure, not a hung suite.
    const require = createRequire(import.meta.url);
    const worker = new Worker(
      `
      const { parentPort, workerData } = require('node:worker_threads');
      const { robotsAllows } = require(workerData.modulePath);
      parentPort.postMessage(workerData.cases.map(({ robots, url }) => robotsAllows(robots, url)));
    `,
      {
        eval: true,
        execArgv: ['--require', require.resolve('tsx/cjs')],
        workerData: {
          modulePath: fileURLToPath(new URL('../src/lib/editorial-fetch.ts', import.meta.url)),
          cases: [
            {
              robots: policy('Disallow: /' + '*a'.repeat(22) + 'b'),
              url: origin + '/' + 'a'.repeat(40) + 'c',
            },
            {
              robots: policy('Disallow: /' + '*a'.repeat(22) + 'b$'),
              url: origin + '/' + 'a'.repeat(40) + 'b',
            },
            { robots: policy('Disallow: /' + '*'.repeat(10_000) + 'end$'), url: origin + '/end' },
          ],
        },
      },
    );
    let deadline: ReturnType<typeof setTimeout> | undefined;
    try {
      const results = await new Promise<boolean[]>((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', reject);
        deadline = setTimeout(
          () => reject(new Error('Robots matcher exceeded its bounded worker deadline')),
          10_000,
        );
      });
      expect(results).toEqual([true, false, false]);
    } finally {
      clearTimeout(deadline);
      await worker.terminate();
    }
  });
});
