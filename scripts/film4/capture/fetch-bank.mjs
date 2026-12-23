// k-0860 v2: copies the PUBLIC Past paper bank (github.com/dinomartino/dse-econ-question-bank, the files the editor's
// "Past paper bank" reads) into the footage store, so a capture can answer `bank.test` from disk and the picker works
// for any topic the AI's pick chooses. Read-only GETs of public files, nothing else; no account, no token.
//
//   node scripts/film4/capture/fetch-bank.mjs [--out=<store>/assets/bank] [--commit=<sha>]   (default: the commit latest.json names)
//
// Writes <out>/manifest.json, <out>/topics/<id>.json, <out>/lq/<id>.json and <out>/README.txt (the commit, the counts,
// when). Every file is checked against the manifest's own `bytes` and `sha256`; a file already on disk that matches is
// kept. The downloaded files are data, never code: they are only ever parsed as JSON and served as JSON.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ASSETS } from '../paths.mjs';

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const REPO = 'dinomartino/dse-econ-question-bank';
const RAW = `https://raw.githubusercontent.com/${REPO}`;
const OUT = path.resolve(opt('out', path.join(ASSETS, 'bank')));

const get = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const latest = JSON.parse((await get(`${RAW}/main/latest.json`)).toString('utf8'));
const commit = opt('commit', latest.commit);
if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`not a commit: ${commit}`);
console.log(`bank commit ${commit} (published ${latest.published}, enabled ${latest.enabled})`);

fs.mkdirSync(path.join(OUT, 'topics'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'lq'), { recursive: true });
const manifestBuf = await get(`${RAW}/${commit}/manifest.json`);
const manifest = JSON.parse(manifestBuf.toString('utf8'));
fs.writeFileSync(path.join(OUT, 'manifest.json'), manifestBuf);

const files = [...manifest.topics, ...(manifest.lq?.topics ?? [])];
let fetched = 0;
let kept = 0;
let bytes = 0;
const queue = [...files];
async function worker() {
  for (let f = queue.shift(); f; f = queue.shift()) {
    const dest = path.join(OUT, f.file);
    if (!path.resolve(dest).startsWith(`${OUT}${path.sep}`)) throw new Error(`refusing a path outside the store: ${f.file}`);
    if (fs.existsSync(dest)) {
      const have = fs.readFileSync(dest);
      if (have.length === f.bytes && sha(have) === f.sha256) { kept++; bytes += have.length; continue; }
    }
    const buf = await get(`${RAW}/${commit}/${f.file}`);
    if (buf.length !== f.bytes || sha(buf) !== f.sha256) throw new Error(`${f.file}: bytes/sha256 do not match the manifest`);
    JSON.parse(buf.toString('utf8')); // data only: it must parse
    fs.writeFileSync(dest, buf);
    fetched++;
    bytes += buf.length;
  }
}
await Promise.all([worker(), worker(), worker(), worker()]);

fs.writeFileSync(path.join(OUT, 'README.txt'), [
  'The public Past paper bank, copied for the film captures (scripts/film4/capture/fetch-bank.mjs).',
  `Source: ${REPO} at commit ${commit} (latest.json, published ${latest.published}).`,
  `Files: manifest.json + ${manifest.topics.length} MC topics + ${manifest.lq?.topics?.length ?? 0} LQ topics = ${files.length + 1}; ${(bytes / 1e6).toFixed(1)} MB of topic files.`,
  'Every topic file was checked against the manifest (bytes and sha256). Public data, read-only; not part of the repo, never uploaded.',
  `Fetched ${new Date().toISOString()}.`, '',
].join('\n'));
console.log(`${files.length} topic files: ${fetched} fetched, ${kept} kept, ${(bytes / 1e6).toFixed(1)} MB → ${OUT}`);
