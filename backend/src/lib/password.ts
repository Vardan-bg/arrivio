/** Keep normal password hashing at cost 10; only test fixtures use a lower cost. */
export function passwordHashRounds(environment: string | undefined): number {
  return environment === 'test' ? 4 : 10;
}
