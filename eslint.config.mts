import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'.test-build',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'scripts',
		'tests',
		'versions.json',
		'main.js',
		'styles.css',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				// Node types are kept out of the project, so name the field ESLint's Node runtime adds.
				tsconfigRootDir: (import.meta as ImportMeta & { dirname: string }).dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		files: ['src/main.ts'],
		rules: {
			// The owner asked for a command named "Open Squad OS", and that is what they type in the palette.
			'obsidianmd/commands/no-plugin-name-in-command-name': 'off',
		},
	},
);
