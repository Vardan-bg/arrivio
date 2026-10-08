export function queueMutationError(error: unknown, t: (key: string) => string): string {
  const message =
    error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
      ? error.message
      : '';
  const code =
    error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
  if (/queue_needs_staffed_service|staffed service/i.test(`${code} ${message}`)) {
    return t('queue.staffedServiceRequired');
  }
  return t('common.error');
}
