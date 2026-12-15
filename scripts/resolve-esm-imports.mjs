import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

async function visit(directory) {
  for (const entry of await readdir(directory)) {
    const path = join(directory, entry);
    const entryStat = await stat(path);
    if (entryStat.isDirectory()) {
      await visit(path);
      continue;
    }

    if (!entry.endsWith('.js')) continue;

    const source = await readFile(path, 'utf8');
    const rewritten = source.replace(
      /((?:from\s*|import\s*\()\s*["'])(\.{1,2}\/[^"']+)(["'])/g,
      (match, prefix, specifier, suffix) => {
        if (/\.(?:js|json|node)$/.test(specifier)) return match;

        const target = resolve(dirname(path), specifier);
        return `${prefix}${specifier}${exists(`${target}.js`) ? '.js' : exists(join(target, 'index.js')) ? '/index.js' : ''}${suffix}`;
      },
    );

    if (rewritten !== source) await writeFile(path, rewritten);
  }
}

function exists(path) {
  try {
    return requireStat(path);
  } catch {
    return false;
  }
}

import { existsSync as requireStat } from 'node:fs';

await visit('dist');
