// Post-build guard rails for mobile safety and CSS scoping.
// Fails the build if main.js pulls in Node/Electron modules, uses regex
// lookbehind (breaks older iOS), or if styles.css leaks outside .squad-os.
import { readFileSync, statSync } from 'node:fs';

const errors = [];
const js = readFileSync('main.js', 'utf8');

for (const match of js.matchAll(/require\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
	if (match[1] !== 'obsidian') errors.push(`main.js requires "${match[1]}" (only "obsidian" is allowed)`);
}
const forbidden = ['process.versions', 'child_process', 'electron', '__dirname', 'Buffer.from', 'window.require'];
for (const word of forbidden) {
	if (js.includes(word)) errors.push(`main.js mentions ${word}`);
}
if (/\(\?<[=!]/.test(js)) errors.push('main.js uses regex lookbehind, which crashes on iOS < 16.4');

// Every CSS selector must be scoped to the plugin.
const css = readFileSync('styles.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const allowed = ['.squad-os', '[data-type="squad-os-view"]', '[data-type=squad-os-view]'];
let depth = 0;
let buffer = '';
const stack = [];
for (const ch of css) {
	if (ch === '{') {
		const head = buffer.trim();
		buffer = '';
		stack.push(head);
		depth++;
		const parent = stack.length > 1 ? stack[stack.length - 2] : '';
		const isAtRule = head.startsWith('@');
		const inKeyframes = parent.startsWith('@keyframes');
		if (!isAtRule && !inKeyframes) {
			for (const selector of head.split(',')) {
				const s = selector.trim();
				if (!allowed.some((a) => s.includes(a))) errors.push(`unscoped CSS selector: ${s}`);
			}
		}
		if (head.startsWith('@keyframes') && !/@keyframes\s+sq-/.test(head)) {
			errors.push(`keyframes must be prefixed with sq-: ${head}`);
		}
	} else if (ch === '}') {
		stack.pop();
		depth--;
		buffer = '';
	} else if (ch === ';' && depth >= 0) {
		buffer = '';
	} else {
		buffer += ch;
	}
}

const size = statSync('main.js').size;
const sizeKb = (size / 1024).toFixed(1);
if (size > 250 * 1024) errors.push(`main.js is ${sizeKb} KB; keep it under 250 KB`);

if (errors.length) {
	console.error('Bundle check failed:\n - ' + errors.join('\n - '));
	process.exit(1);
}
console.log(`Bundle check passed: main.js ${sizeKb} KB, styles.css scoped.`);
