import assert from 'node:assert/strict';
import test from 'node:test';
import { codeDigest, createSigningSession, readSigningSession, sameDigest } from '../lib/signingPolicy.ts';

const secret = 'g'.repeat(48);
const first = 'a'.repeat(43);
const second = 'b'.repeat(43);

test('a sessão pública só é válida para seu próprio convite e expira', () => {
  const session = createSigningSession(first, 5000, secret);
  assert.equal(readSigningSession(session, first, 4999, secret), true);
  assert.equal(readSigningSession(session, second, 4999, secret), false);
  assert.equal(readSigningSession(session, first, 5000, secret), false);
  assert.equal(readSigningSession(session, first, 4999, 'h'.repeat(48)), false);
});

test('o código do e-mail é vinculado ao convite e à emissão', () => {
  const digest = codeDigest(first, 'nonce', '004829', secret);
  assert.equal(sameDigest(digest, codeDigest(first, 'nonce', '004829', secret)), true);
  assert.equal(sameDigest(digest, codeDigest(second, 'nonce', '004829', secret)), false);
  assert.equal(sameDigest(digest, codeDigest(first, 'other', '004829', secret)), false);
  assert.equal(sameDigest(digest, codeDigest(first, 'nonce', '004830', secret)), false);
});
