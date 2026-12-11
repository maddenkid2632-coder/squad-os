import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets, redactSecrets } from '../src/data/secrets';

const hidden = (text: string) => redactSecrets(text).text;
const kinds = (text: string) => findSecrets(text).map((s) => s.kind);

test('hides hex private keys but keeps wallet addresses', () => {
	// Sample values are assembled at run time so no literal looks like a real credential.
	const key = '0x' + '4c0883a69102937d6231471b5dbb6204' + 'fe5129617082792ae468d01a3f362318';
	assert.equal(hidden(`my key ${key} ok`), 'my key [hidden: possible private key] ok');
	assert.equal(hidden('send to 0x742d35Cc6634C0532925a3b844Bc454e4438f44e'), 'send to 0x742d35Cc6634C0532925a3b844Bc454e4438f44e');
});

test('hides base58 secret keys but keeps token mints and addresses', () => {
	const secret = '3' + 'Kz9'.repeat(29);
	assert.equal(secret.length, 88);
	assert.deepEqual(kinds(`export: ${secret}`), ['private-key']);
	assert.deepEqual(kinds('mint 7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr and So11111111111111111111111111111111111111112'), []);
});

test('leaves hashes and signatures inside links alone', () => {
	const sig = '5x'.repeat(44);
	const hash = '0x' + 'ab'.repeat(32);
	assert.deepEqual(kinds(`tx https://solscan.io/tx/${sig} and https://etherscan.io/tx/${hash}`), []);
});

test('hides seed phrases', () => {
	assert.equal(
		hidden('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'),
		'[hidden: seed phrase]',
	);
	assert.equal(
		hidden('seed: legal winner thank year wave sausage worth useful legal winner thank yellow'),
		'seed: [hidden: seed phrase]',
	);
	const oneWordPerLine = 'legal\nwinner\nthank\nyear\nwave\nsausage\nworth\nuseful\nlegal\nwinner\nthank\nyellow';
	assert.deepEqual(kinds(oneWordPerLine), ['seed-phrase']);
});

test('does not mistake ordinary sentences for seed phrases', () => {
	assert.deepEqual(kinds('ok so i think we should move the batching to the new endpoint later today and then retest'), []);
	assert.deepEqual(kinds('the scanner flagged three new tokens below the liquidity bar, watch them closely tonight'), []);
	assert.deepEqual(kinds('deploy the new batch then check logs and ping the scanner when done'), []);
	assert.deepEqual(kinds('one two three'), []);
});

test('hides API tokens by their known shapes', () => {
	const samples = [
		'xai-' + 'aB3'.repeat(16),
		'sk-ant-api03-' + 'Ab1_'.repeat(10),
		'ghp_' + 'a1B2'.repeat(9),
		'github_pat_' + 'A1b2_'.repeat(6),
		'xox' + 'b-1234567890-abcdefABCDEF',
		'AKI' + 'AIOSFODNN7EXAMPLE',
		['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'].join('.'),
		'A'.repeat(21) + 'MLhe' + 'A'.repeat(7) + '0%2BuSeid%2BULvsea4JtiGRiSDSJSI%3DEUifiRBkKG5E2XzMDjRfl76ZC9Ub0wnz4XsNiRVBChTYbJcE3F',
		'123456789:AAH' + 'x'.repeat(32),
	];
	for (const token of samples) {
		assert.equal(hidden(`use ${token} now`), 'use [hidden: API token] now', token);
	}
});

test('hides values after secret labels and Bearer', () => {
	assert.equal(hidden('api_key: abcd1234efgh5678'), 'api_key: [hidden: secret]');
	assert.equal(hidden('Consumer secret = "Zx81kk2Lmq0099aa"'), 'Consumer secret = "[hidden: secret]"');
	assert.equal(hidden('password=hunter2hunter'), 'password=[hidden: password]');
	assert.equal(hidden('Authorization: Bearer abcdefghijklmnopqrstuvwx123'), 'Authorization: Bearer [hidden: API token]');
	assert.deepEqual(kinds('the password is in the vault manager'), []);
});

test('hides PEM blocks and key byte arrays', () => {
	assert.equal(
		// Built from parts so the fake key never appears whole in the source.
		hidden(['-----BEGIN', 'PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END', 'PRIVATE KEY-----\nthanks'].join(' ')),
		'[hidden: private key]\nthanks',
	);
	const bytes = '[' + Array.from({ length: 64 }, (_, i) => (i * 7) % 256).join(',') + ']';
	assert.deepEqual(kinds(`keypair ${bytes}`), ['private-key']);
	assert.deepEqual(kinds('scores [1, 2, 3]'), []);
});

test('counts every secret and leaves normal chat untouched', () => {
	const text = `a ${'xai-' + 'q'.repeat(30)} b ${'ghp_' + 'z'.repeat(36)}`;
	const result = redactSecrets(text);
	assert.equal(result.found.length, 2);
	assert.equal(result.text, 'a [hidden: API token] b [hidden: API token]');
	const plain = '$PEPE up 45% in 10 min https://dexscreener.com/solana/7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr 👀';
	assert.deepEqual(redactSecrets(plain), { text: plain, found: [] });
});
