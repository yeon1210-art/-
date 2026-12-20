import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class Bucket {
  constructor() { this.items = new Map(); }
  async get(key) { const value = this.items.get(key); return value == null ? null : { text: async () => value }; }
  async put(key, value) { this.items.set(key, String(value)); }
  async delete(key) { this.items.delete(key); }
  async list({ prefix, cursor }) { const keys = [...this.items.keys()].filter(x => x.startsWith(prefix)); return { objects: keys.map(key => ({ key })), truncated: false }; }
}
const source = fs.readFileSync(new URL('../worker/index.js', import.meta.url), 'utf8');
const worker = (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).default;
test('배포용 Worker의 교사·학생 흐름', async () => {
  const env = { BUCKET: new Bucket(), OWNER_EMAIL: 'owner@example.com' }; let cookie = '';
  async function call(path, method = 'GET', data, owner = false) {
    const req = new Request('https://example.com' + path, { method, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(owner ? { 'oai-authenticated-user-email': 'OWNER@example.com' } : {}) }, body: data ? JSON.stringify(data) : undefined });
    const res = await worker.fetch(req, env); if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    return { status: res.status, body: await res.json() };
  }
  assert.equal((await call('/api/setup', 'POST', { username: 'teacher', password: 'strong-test-password' })).status, 403);
  assert.equal((await call('/api/status')).body.setupAllowed, false);
  assert.equal((await call('/api/status', 'GET', undefined, true)).body.setupAllowed, true);
  assert.equal((await call('/api/setup', 'POST', { username: 'teacher', password: 'strong-test-password' }, true)).status, 200);
  assert.equal((await call('/api/login', 'POST', { username: 'teacher', password: 'strong-test-password' })).status, 200);
  const teacher = (await call('/api/teacher')).body;
  const p = teacher.problems.find(x => x.prompt === '국밥');
  const publicProblems = (await call('/api/problems')).body.problems;
  assert.ok(publicProblems.length);
  assert.equal(publicProblems.find(x => x.id === p.id).category, undefined);
  const wrong = (await call('/api/check', 'POST', { problemId: p.id, stage: 'first', answer: '국밥' })).body;
  assert.equal(wrong.reveal, false);
  const solved = (await call('/api/check', 'POST', { problemId: p.id, stage: 'second', attemptToken: wrong.attemptToken, answer: '국빱' })).body;
  assert.equal(solved.correct, true);
  assert.equal(solved.category, '된소리되기');
  const concept = (await call('/api/concept')).body;
  assert.equal(concept.title, '음운의 기본 개념');
  assert.equal(concept.answers, undefined);
  const conceptWrong = (await call('/api/concept/check', 'POST', { stage: 'first', answers: ['소리의', '가장', '큰', '자음', '모음', '자음', '모음'] })).body;
  assert.equal(conceptWrong.reveal, false);
  assert.deepEqual(conceptWrong.incorrectIndices, [2]);
  const conceptSolved = (await call('/api/concept/check', 'POST', { stage: 'second', attemptToken: conceptWrong.attemptToken, answers: ['소리의', '가장', '작은', '자음', '모음', '자음', '모음'] })).body;
  assert.equal(conceptSolved.correct, true);
  assert.equal(conceptSolved.answers[2], '작은');
  assert.equal((await call('/api/teacher')).body.summary.find(x => x.category === '된소리되기').attempts, 1);
  assert.equal((await call('/api/teacher')).body.summary.find(x => x.category === '음운의 개념').attempts, 1);
});
