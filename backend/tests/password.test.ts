import { describe, expect, it } from 'vitest';

import { passwordHashRounds } from '../src/lib/password';

describe('password hashing cost', () => {
  it('uses the fast cost only for the test environment', () => {
    expect(passwordHashRounds('test')).toBe(4);
  });

  it.each([undefined, '', 'production', 'development', 'staging', 'TEST'])(
    'keeps cost 10 for environment %s',
    (environment) => {
      expect(passwordHashRounds(environment)).toBe(10);
    },
  );
});
