import esbuild from 'esbuild';
import process from 'node:process';

const banner = `/*
Squad OS. Bundled by esbuild; the TypeScript source is in the plugin's GitHub repository.
*/
`;

const prod = process.argv[2] === 'production';

// Node built-ins and Electron are deliberately NOT marked external:
// importing them fails the build instead of crashing on mobile at runtime.
const jsContext = await esbuild.context({
	banner: { js: banner },
	entryPoints: ['src/main.ts'],
	bundle: true,
	platform: 'browser',
	external: ['obsidian'],
	format: 'cjs',
	// Obsidian mobile runs in the system web view (WKWebView on iOS).
	target: ['es2020', 'safari15', 'chrome100'],
	logLevel: 'info',
	sourcemap: prod ? false : 'inline',
	treeShaking: true,
	outfile: 'main.js',
	minify: prod,
	legalComments: 'none',
});

const cssContext = await esbuild.context({
	entryPoints: ['src/styles/index.css'],
	bundle: true,
	target: ['safari15', 'chrome100'],
	logLevel: 'info',
	outfile: 'styles.css',
	minify: false,
});

if (prod) {
	await jsContext.rebuild();
	await cssContext.rebuild();
	await jsContext.dispose();
	await cssContext.dispose();
	process.exit(0);
} else {
	await jsContext.watch();
	await cssContext.watch();
}
