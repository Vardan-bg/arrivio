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
// A --clear in one checkout must not remove another checkout's active cache.
const checkoutKey = createHash('sha256').update(__dirname).digest('hex').slice(0, 12);
config.cacheStores = [
  new FileStore({ root: path.join(os.tmpdir(), `attndio-metro-${checkoutKey}`) }),
];

module.exports = withNativeWind(config, { input: './src/global.css' });
