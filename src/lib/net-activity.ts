type Listener = (active: number) => void;

let active = 0;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener(active);
}

/** Wrap a request so the global activity indicator knows something is in flight. */
export function beginRequest(): void {
  active += 1;
  emit();
}

export function endRequest(): void {
  active = Math.max(0, active - 1);
  emit();
}

export function subscribeNetActivity(listener: Listener): () => void {
  listeners.add(listener);
  listener(active);
  return () => {
    listeners.delete(listener);
  };
}
