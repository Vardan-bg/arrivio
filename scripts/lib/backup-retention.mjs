/** Protect the newest successful snapshot on each of the last seven backed-up UTC days. */
export function protectedSnapshots(snapshots, keepDays = 7) {
  if (!Number.isInteger(keepDays) || keepDays < 1) throw new Error('Invalid keepDays');
  const days = new Set();
  const protectedIds = new Set();
  for (const snapshot of [...snapshots].sort((a, b) => Date.parse(b.time) - Date.parse(a.time))) {
    if (!/^[a-f0-9]{64}$/.test(snapshot.id) || !Number.isFinite(Date.parse(snapshot.time)))
      throw new Error('Invalid snapshot inventory');
    const day = new Date(snapshot.time).toISOString().slice(0, 10);
    if (!days.has(day) && days.size < keepDays) {
      days.add(day);
      protectedIds.add(snapshot.id);
    }
  }
  return protectedIds;
}

export function cleanupCandidate(snapshots, keepDays = 7) {
  const protectedIds = protectedSnapshots(snapshots, keepDays);
  return (
    [...snapshots]
      .filter((snapshot) => !protectedIds.has(snapshot.id))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))[0] ?? null
  );
}

export function validateLimits({ threshold, target, hardLimit, keepDays }) {
  if (
    ![threshold, target, hardLimit].every((n) => Number.isSafeInteger(n) && n > 0) ||
    !(target < threshold && threshold < hardLimit) ||
    !Number.isInteger(keepDays) ||
    keepDays < 7
  )
    throw new Error('Invalid backup limits; retain at least seven backed-up days');
}

/** The adapter must remeasure physical storage after each prune: deduplicated sizes are not additive. */
export async function cleanupRepository(adapter, limits) {
  validateLimits(limits);
  let bytes = await adapter.size();
  const beforeBytes = bytes;
  const deleted = [];
  if (bytes < limits.threshold) return { beforeBytes, afterBytes: bytes, deleted };
  while (bytes > limits.target) {
    const candidate = cleanupCandidate(await adapter.snapshots(), limits.keepDays);
    if (!candidate)
      throw new Error('Backup capacity exhausted; protected restore points preserved');
    await adapter.remove(candidate.id);
    deleted.push(candidate.id);
    bytes = await adapter.size();
    if (deleted.length >= 100) throw new Error('Cleanup operation limit reached');
  }
  return { beforeBytes, afterBytes: bytes, deleted };
}

export function assertUploadFits(repositoryBytes, sourceBytes, hardLimit) {
  const reservedBytes = Math.ceil(sourceBytes * 1.1) + 64 * 1024 * 1024;
  if (
    ![repositoryBytes, sourceBytes, hardLimit].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    repositoryBytes + reservedBytes >= hardLimit
  )
    throw new Error('Upload refused by backup storage guard');
}
