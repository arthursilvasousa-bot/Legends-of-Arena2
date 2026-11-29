import { createHash } from 'node:crypto';
import {
  createWriteStream,
  mkdirSync,
  readFileSync,
  existsSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const metaPath = join(root, 'packaging/linux/node-dist.json');
const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
const cacheDir = join(root, 'packaging/cache');
const archivePath = join(cacheDir, meta.artifact);
const extractDir = join(cacheDir, `node-v${meta.version}-linux-x64`);
const outDir = join(root, 'packaging/cache/node-linux-x64');

mkdirSync(cacheDir, { recursive: true });

const base = meta.officialBaseUrl;
const archiveUrl = `${base}/v${meta.version}/${meta.artifact}`;
const sumsUrl = `${base}/v${meta.version}/SHASUMS256.txt`;

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${url}: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

async function expectedSha256(fileName) {
  const res = await fetch(sumsUrl);
  if (!res.ok) throw new Error(`SHASUMS fetch failed: ${res.status}`);
  const text = await res.text();
  for (const line of text.split('\n')) {
    const m = line.match(/^([a-f0-9]{64})\s+(\S+)/);
    if (m && m[2] === fileName) return m[1];
  }
  throw new Error(`SHA256 not found for ${fileName}`);
}

function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

if (!existsSync(archivePath)) {
  console.log(`Downloading ${archiveUrl}`);
  await download(archiveUrl, archivePath);
}

const expected = await expectedSha256(meta.artifact);
const actual = sha256File(archivePath);
if (actual !== expected) {
  rmSync(archivePath, { force: true });
  throw new Error(`Node checksum mismatch: expected ${expected}, got ${actual}`);
}

const provenancePath = join(cacheDir, 'node-provenance.json');
writeFileSync(
  provenancePath,
  `${JSON.stringify(
    {
      version: meta.version,
      artifact: meta.artifact,
      url: archiveUrl,
      sha256: expected,
      verifiedAt: new Date().toISOString(),
    },
    null,
    2
  )}\n`
);

if (!existsSync(join(extractDir, 'bin', 'node'))) {
  execSync(`tar -xJf ${JSON.stringify(archivePath)} -C ${JSON.stringify(cacheDir)}`, { stdio: 'inherit' });
}

if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true });
execSync(`cp -a ${JSON.stringify(extractDir)} ${JSON.stringify(outDir)}`, { stdio: 'inherit' });

console.log(`Node ${meta.version} ready at ${outDir}`);
console.log(`SHA256 ${expected}`);