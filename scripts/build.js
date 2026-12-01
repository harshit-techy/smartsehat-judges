import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { centrebookBuild } = JSON.parse(await readFile('package.json', 'utf8'));
const { files, directories } = centrebookBuild;
const dist = 'dist';

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : path;
  }))).flat();
}

const worker = await readFile('sw.js', 'utf8');
const paths = [...files, ...(await Promise.all(directories.map(listFiles))).flat()].sort();
const content = await Promise.all(paths.map((path) => readFile(path)));
const hash = createHash('sha256').update(worker);
for (const [index, path] of paths.entries()) hash.update(path + '\0').update(content[index]);
const version = hash.digest('hex').slice(0, 20);

await rm(dist, { recursive: true, force: true });
await mkdir(dist);
await Promise.all([...files, ...directories].map((path) => cp(path, join(dist, path), { recursive: true })));
await writeFile(join(dist, 'sw.js'), worker
  .replace('__CENTREBOOK_VERSION__', version)
  .replace('__CENTREBOOK_FILES__', JSON.stringify(paths)));
