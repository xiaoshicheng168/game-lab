// No packages required. Node 22+; this does not start a server or access browser data.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { engineTests } from './engine-tests.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const results = [];
await engineTests(async (label, fn) => {
  try {
    await fn();
    results.push({ label, passed: true });
    console.log(`PASS ${label}`);
  } catch (error) {
    results.push({ label, passed: false, error: error.message });
    console.log(`FAIL ${label}: ${error.message}`);
  }
});

const syntax = [];
for (const directory of ['js', 'tests']) {
  for (const filename of (await readdir(`${root}${directory}`)).sort()) {
    if (!/\.m?js$/.test(filename)) continue;
    const path = `${directory}/${filename}`;
    const result = spawnSync(process.execPath, ['--check', `${root}${path}`], { encoding: 'utf8' });
    syntax.push({ path, passed: result.status === 0, ...(result.status === 0 ? {} : { error: result.stderr || String(result.error) }) });
    console.log(`${result.status === 0 ? 'PASS' : 'FAIL'} syntax ${path}`);
  }
}
const report = {
  scope: 'Pure JavaScript engine, question bank, report generation and JavaScript syntax only; no browser, IndexedDB or HTTP integration tested.',
  executedAt: new Date().toISOString(), nodeVersion: process.version, executable: process.execPath,
  totals: { tests: results.length, passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, syntaxFiles: syntax.length, syntaxPassed: syntax.filter(r => r.passed).length },
  results, syntax,
};
await mkdir(`${root}tests/evidence`, { recursive: true });
await writeFile(`${root}tests/evidence/engine-results.json`, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report.totals));
process.exitCode = results.some(r => !r.passed) || syntax.some(r => !r.passed) ? 1 : 0;
