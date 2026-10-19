import { rmSync } from 'node:fs';

// A fresh export must not inherit locale/entity HTML from a previous build:
// a disabled language or removed entity would otherwise keep a stale indexable
// page and old canonical/hreflang values on a non-atomic host.
rmSync('dist', { recursive: true, force: true });
