const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const { FileStore } = require('@expo/metro-config/file-store');
const { createHash } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');

const config = getDefaultConfig(__dirname);
config.projectRoot = __dirname;

// Scratch worktrees contain whole dependency trees. Watching them exhausts
// Windows handles and can pollute Expo's generated routes with unrelated files.
const projectPattern = __dirname
  .replace(/\\/g, '/')
  .split('/')
  .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('[\\\\/]');
const previousBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(previousBlockList)
    ? previousBlockList
    : previousBlockList
      ? [previousBlockList]
      : []),
  new RegExp(`^${projectPattern}[\\\\/]\\.tmp(?:[\\\\/]|$)`),
];
config.maxWorkers = Math.min(config.maxWorkers ?? 2, 2);

/**
 * In-memory Metro transform cache.
 *
 * A FileStore creates one file per cached transform. On a OneDrive-backed
 * checkout antivirus/cloud filters keep handles on those files, and a long
 * session makes Metro fail with `EMFILE: too many open files` (we saw ~78k
 * files and repeated crashes). Keeping the cache in memory removes that file
 * handle pressure entirely. The trade-off is a cold transform cache after a
 * Metro restart; the dev-host already starts with `--clear`, so it lost the
 * disk cache on every start anyway.
 *
 * `EXPO_METRO_CACHE=file|memory` overrides the automatic choice.
 */
class MemoryStore {
  #entries = new Map();

  async get(key) {
    return this.#entries.get(Buffer.isBuffer(key) ? key.toString('hex') : String(key)) ?? null;
  }

  async set(key, value) {
    this.#entries.set(Buffer.isBuffer(key) ? key.toString('hex') : String(key), value);
  }

  clear() {
    this.#entries.clear();
  }
}

const cacheMode = process.env.EXPO_METRO_CACHE;
const onOneDrive = /(?:^|[\\/])OneDrive(?:[\\/]|$)/i.test(__dirname);
const useMemoryCache =
  cacheMode === 'memory' || (cacheMode !== 'file' && onOneDrive);
// A --clear in one checkout must not remove another checkout's active cache.
const checkoutKey = createHash('sha256').update(__dirname).digest('hex').slice(0, 12);
config.cacheStores = useMemoryCache
  ? [new MemoryStore()]
  : [new FileStore({ root: path.join(os.tmpdir(), `attndio-metro-${checkoutKey}`) })];

module.exports = withNativeWind(config, { input: './src/global.css' });
