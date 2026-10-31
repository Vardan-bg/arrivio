const SHA256_FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/i;
const APPLE_TEAM_ID = /^[A-Z0-9]{10}$/;

export const DEEP_LINK_PATHS = {
  aasa: '/.well-known/apple-app-site-association',
  assetlinks: '/.well-known/assetlinks.json',
};

function result() {
  return { errors: [], blockers: [], warnings: [] };
}

export function isSha256Fingerprint(value) {
  return typeof value === 'string' && SHA256_FINGERPRINT.test(value.trim());
}

export function validateAasa(document, { bundleId }) {
  const out = result();
  const details = document?.applinks?.details;
  if (!Array.isArray(details) || details.length === 0) {
    out.errors.push('applinks.details must be a non-empty array');
    return out;
  }

  details.forEach((detail, index) => {
    const appIds = detail?.appIDs;
    if (!Array.isArray(appIds) || appIds.length === 0) {
      out.errors.push(`applinks.details[${index}].appIDs must be a non-empty array`);
    } else {
      for (const appId of appIds) {
        if (typeof appId !== 'string' || appId.length === 0) {
          out.errors.push(`applinks.details[${index}].appIDs contains a non-string value`);
          continue;
        }
        if (appId.includes('REPLACE_WITH')) {
          out.blockers.push(
            'Apple Team ID is still the REPLACE_WITH_APPLE_TEAM_ID placeholder; universal links stay disabled',
          );
          continue;
        }
        const [teamId, ...bundleParts] = appId.split('.');
        if (!APPLE_TEAM_ID.test(teamId) || bundleParts.join('.') !== bundleId) {
          out.errors.push(`invalid appID "${appId}"; expected <10-character Team ID>.${bundleId}`);
        }
      }
    }

    const components = detail?.components;
    if (!Array.isArray(components) || !components.some((component) => component?.['/'] === '*')) {
      out.errors.push(
        `applinks.details[${index}].components must include a {"\/":"*"} catch-all component`,
      );
    }
  });

  return out;
}

export function validateAssetlinks(document, { packageName }) {
  const out = result();
  if (!Array.isArray(document) || document.length === 0) {
    out.errors.push('assetlinks.json must be a non-empty array');
    return out;
  }

  document.forEach((entry, index) => {
    const relation = entry?.relation;
    if (
      !Array.isArray(relation) ||
      !relation.includes('delegate_permission/common.handle_all_urls')
    ) {
      out.errors.push(
        `assetlinks[${index}].relation must include delegate_permission/common.handle_all_urls`,
      );
    }

    const target = entry?.target;
    if (target?.namespace !== 'android_app') {
      out.errors.push(`assetlinks[${index}].target.namespace must be android_app`);
    }
    if (target?.package_name !== packageName) {
      out.errors.push(
        `assetlinks[${index}].target.package_name must be ${packageName}, found ${String(
          target?.package_name,
        )}`,
      );
    }

    const fingerprints = target?.sha256_cert_fingerprints;
    if (!Array.isArray(fingerprints) || fingerprints.length === 0) {
      out.errors.push(`assetlinks[${index}].target.sha256_cert_fingerprints must not be empty`);
      return;
    }
    const valid = new Set();
    for (const fingerprint of fingerprints) {
      if (typeof fingerprint === 'string' && fingerprint.includes('REPLACE_WITH')) {
        out.blockers.push(`Play App Signing SHA-256 is still a placeholder`);
        continue;
      }
      if (!isSha256Fingerprint(fingerprint)) {
        out.errors.push(
          `invalid SHA-256 certificate fingerprint "${String(fingerprint)}"; expected 32 colon-separated hex pairs`,
        );
        continue;
      }
      valid.add(fingerprint.trim().toUpperCase());
    }
    if (valid.size === 1) {
      out.warnings.push(
        'only one SHA-256 fingerprint is listed; Play-distributed builds also need the Play App Signing certificate',
      );
    }
  });

  return out;
}

export function headerBlock(text, path) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === path);
  if (start === -1) return null;
  const block = [lines[start]];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (line.trim() === '' || !/^\s/.test(line)) break;
    block.push(line);
  }
  return block.join('\n');
}

export function validateHeaders(text) {
  const out = result();
  const aasa = headerBlock(text, DEEP_LINK_PATHS.aasa);
  if (!aasa) {
    out.errors.push(`_headers is missing a rule for ${DEEP_LINK_PATHS.aasa}`);
  } else if (!/^\s+content-type:\s*application\/json\s*$/im.test(aasa)) {
    out.errors.push(`_headers must set Content-Type: application/json for ${DEEP_LINK_PATHS.aasa}`);
  }

  const assetlinks = headerBlock(text, DEEP_LINK_PATHS.assetlinks);
  if (!assetlinks) {
    out.errors.push(`_headers is missing a rule for ${DEEP_LINK_PATHS.assetlinks}`);
  } else if (!/^\s+content-type:\s*application\/json\s*$/im.test(assetlinks)) {
    out.errors.push(
      `_headers must set Content-Type: application/json for ${DEEP_LINK_PATHS.assetlinks}`,
    );
  }

  return out;
}
