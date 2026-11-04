/** Operator, kiosk and embed routes must stay free of customer support UI. */
export function supportEnabledOnRoute(pathname: string) {
  return !pathname
    .split('/')
    .some(
      (part) => part === 'operator' || part === 'monitor' || part === 'embed' || part === 'device',
    );
}
