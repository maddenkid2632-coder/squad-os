// Bundles tests/*.test.ts with esbuild and runs them with node:test.
// Only pure modules (no `obsidian` import) are tested here.
import esbuild from 'esbuild';
import { readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const outdir = '.test-build';
rmSync(outdir, { recursive: true, force: true });
const entries = readdirSync('tests')
	.filter((f) => f.endsWith('.test.ts'))
	.map((f) => path.join('tests', f));

await esbuild.build({
	entryPoints: entries,
	outdir,
	bundle: true,
	platform: 'node',
	format: 'esm',
	outExtension: { '.js': '.mjs' },
	external: ['node:*'],
	logLevel: 'warning',
});

const files = readdirSync(outdir).map((f) => path.join(outdir, f));
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
rmSync(outdir, { recursive: true, force: true });
process.exit(result.status ?? 1);
