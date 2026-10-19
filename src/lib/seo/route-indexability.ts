import { restGet } from '@/lib/public/rest';

type StaticIndexingRow = { route_id: string; is_indexable: boolean };

const SCRIPT_ID = '__seo_static_index__';

/**
 * Admin-controlled indexing state for the static/category routes. The map is
 * primed once during static export and serialized into the head by `SeoHead`,
 * so client navigation reads the same state as the prerendered HTML.
 */
let cache: Record<string, boolean> | null = null;

function readClientMap(): Record<string, boolean> | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(SCRIPT_ID);
  if (!el?.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    /* fall through */
  }
  return null;
}

/** Build-time priming; called once from the locale layout's static params. */
export async function primeStaticRouteIndexing(): Promise<void> {
  if (cache) return;
  const rows = await restGet<StaticIndexingRow[]>('static_route_indexing', {
    select: 'route_id,is_indexable',
    limit: '1000',
  });
  cache = Object.fromEntries(
    rows.map((row) => [row.route_id.replace(/^static:/, ''), row.is_indexable]),
  );
}

/** Current map; empty in the fallback shell (which is always noindex). */
export function staticRouteIndexing(): Record<string, boolean> {
  return cache ?? readClientMap() ?? {};
}

/** Defaults to indexable when the build map is unavailable (fallback shell). */
export function staticRouteIndexable(path: string): boolean {
  return staticRouteIndexing()[path] ?? true;
}
