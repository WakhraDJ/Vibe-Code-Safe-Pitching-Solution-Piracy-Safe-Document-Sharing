import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signLink, verifyLink, verifyPow, sha256, leadingZeroBits } from '../src/crypto.js';

const SECRET = 'test-secret';

test('a signed link verifies', async () => {
  const exp = Date.now() + 60_000;
  const token = await signLink(SECRET, 'abcdefgh1234', exp);
  assert.deepEqual(await verifyLink(SECRET, token), { linkId: 'abcdefgh1234', expiresAt: exp });
});

test('an edited expiry, id or signature fails', async () => {
  const exp = Date.now() + 60_000;
  const token = await signLink(SECRET, 'abcdefgh1234', exp);
  const [id, e, sig] = token.split('.');
  assert.equal(await verifyLink(SECRET, `${id}.${Number(e) + 1}.${sig}`), null);
  assert.equal(await verifyLink(SECRET, `abcdefgh9999.${e}.${sig}`), null);
  const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
  assert.equal(await verifyLink(SECRET, `${id}.${e}.${flipped}`), null);
  assert.equal(await verifyLink('other-secret', token), null);
});

test('an expired link fails', async () => {
  const token = await signLink(SECRET, 'abcdefgh1234', Date.now() - 1);
  assert.equal(await verifyLink(SECRET, token), null);
});

test('junk tokens fail', async () => {
  for (const t of ['', 'x', 'a.b', 'a.b.c.d', '../../etc.1.x', null, undefined]) assert.equal(await verifyLink(SECRET, t), null);
});

test('leading zero bits are counted correctly', () => {
  assert.equal(leadingZeroBits(new Uint8Array([0, 0, 0x80])), 16);
  assert.equal(leadingZeroBits(new Uint8Array([0, 0x0f])), 12);
  assert.equal(leadingZeroBits(new Uint8Array([0xff])), 0);
});

test('proof of work: a found nonce passes, a wrong one fails', async () => {
  const challenge = 'chal';
  const bits = 10;
  let nonce = 0;
  while (leadingZeroBits(await sha256(`${challenge}:${nonce.toString(36)}`)) < bits) nonce++;
  assert.equal(await verifyPow(challenge, nonce.toString(36), bits), true);
  assert.equal(await verifyPow('other', nonce.toString(36), bits + 8), false);
  assert.equal(await verifyPow(challenge, 'x'.repeat(40), 1), false);
});
