import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * `react-native-svg` forwards unknown props to the DOM `<svg>` on web. Passing
 * `accessible={false}` therefore reaches React DOM as a non-boolean attribute
 * and logs "Received `false` for a non-boolean attribute `accessible`". Use
 * `aria-hidden` on web (or rely on a parent View) instead.
 */
const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return walk(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

/** Returns the opening `<Svg ...>` tag, honouring braces and quoted strings. */
function svgTags(source: string): string[] {
  const tags: string[] = [];
  const opener = /<Svg\b/g;
  let match: RegExpExecArray | null;
  while ((match = opener.exec(source))) {
    let depth = 0;
    let quote: string | null = null;
    for (let i = match.index + match[0].length; i < source.length; i++) {
      const char = source[i];
      if (quote) {
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'" || char === '`') quote = char;
      else if (char === '{') depth++;
      else if (char === '}') depth--;
      else if (char === '>' && depth === 0) {
        tags.push(source.slice(match.index, i + 1));
        opener.lastIndex = i + 1;
        break;
      }
    }
  }
  return tags;
}

it('never passes `accessible` to a react-native-svg element', () => {
  const offenders = walk(SRC)
    .filter((file) => !relative(SRC, file).startsWith(`__tests__${sep}`))
    .filter((file) => svgTags(readFileSync(file, 'utf8')).some((tag) => /\baccessible\b/.test(tag)))
    .map((file) => relative(process.cwd(), file));

  expect(offenders).toEqual([]);
});
