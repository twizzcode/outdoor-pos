import assert from 'node:assert/strict';
import { safeRedirect } from './forms';

assert.equal(safeRedirect('/transaksi?id=1', '/dashboard'), '/transaksi?id=1');
for (const value of [
	'https://evil.test',
	'//evil.test',
	'/path/..//evil.test',
	'/%2e%2e//evil.test',
	'not-a-path',
	'/\\evil',
	'%'
]) {
	assert.equal(safeRedirect(value, '/dashboard'), '/dashboard');
}
assert.equal(safeRedirect(null, '/dashboard'), '/dashboard');

console.log('forms: ok');
