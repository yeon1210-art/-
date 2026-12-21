import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const conceptSeed = JSON.parse(fs.readFileSync(new URL('../../concept-quiz.json', import.meta.url), 'utf8'));
const replacements = JSON.parse(fs.readFileSync(new URL('../../pronunciation-replacements.json', import.meta.url), 'utf8'));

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
  const p = teacher.problems.find(x => x.prompt === '식당');
  const publicProblems = (await call('/api/problems')).body.problems;
  assert.ok(publicProblems.length);
  assert.ok(replacements.every(r => publicProblems.some(p => p.prompt === r.prompt) && !publicProblems.some(p => p.prompt === r.oldPrompt)));
  assert.equal(publicProblems.find(x => x.id === p.id).category, undefined);
  const wrong = (await call('/api/check', 'POST', { problemId: p.id, stage: 'first', answer: '식당' })).body;
  assert.equal(wrong.reveal, false);
  const solved = (await call('/api/check', 'POST', { problemId: p.id, stage: 'second', attemptToken: wrong.attemptToken, answer: '식땅' })).body;
  assert.equal(solved.correct, true);
  assert.equal(solved.category, '된소리되기');
  assert.match(solved.conceptDefinition, /예사소리.*된소리/);
  assert.ok(conceptSeed.slice(1).every(quiz => quiz.definition));
  const concept = (await call('/api/concept')).body;
  assert.equal(concept.quizzes.length, 9);
  assert.deepEqual(concept.quizzes.slice(1).map(q => q.title), teacher.summary.slice(0, 8).map(x => x.category));
  assert.ok(concept.quizzes.every(q => q.answers === undefined && q.explanation === undefined && q.paragraphs.every(p => p.initials === undefined)));
  const conceptWrong = (await call('/api/concept/check', 'POST', { quizId: 'phoneme-basics', stage: 'first', answers: ['소리의', '가장', '큰', '자음', '모음', '자음', '모음'] })).body;
  assert.equal(conceptWrong.reveal, false);
  assert.deepEqual(conceptWrong.incorrectIndices, [2]);
  assert.deepEqual(conceptWrong.initialHints, [{ index: 2, initials: 'ㅈㅇ' }]);
  const conceptSolved = (await call('/api/concept/check', 'POST', { quizId: 'phoneme-basics', stage: 'second', attemptToken: conceptWrong.attemptToken, answers: ['소리의', '가장', '작은', '자음', '모음', '자음', '모음'] })).body;
  assert.equal(conceptSolved.correct, true);
  assert.equal(conceptSolved.answers[2], '작은');
  for (const quiz of conceptSeed.slice(1)) {
    const result = (await call('/api/concept/check', 'POST', { quizId: quiz.id, stage: 'first', answers: quiz.answers })).body;
    assert.equal(result.correct, true, quiz.title);
  }
  assert.equal((await call('/api/teacher')).body.summary.find(x => x.category === '된소리되기').attempts, 1);
  assert.equal((await call('/api/teacher')).body.summary.find(x => x.category === '음운의 개념').attempts, 1);
  assert.ok(conceptSeed.slice(1).every(q => teacher.summary.some(x => x.category === `개념 · ${q.title}`)));
});

test('기존 저장소의 교사 정보와 결과를 유지하며 중복 예시를 교체한다', async () => {
  const bucket = new Bucket();
  const teacher = { username: 'teacher', salt: 'existing-salt', hash: 'existing-hash' };
  const old = replacements.map((r, index) => ({ id: `old-${index}`, type: 'word', prompt: r.oldPrompt, answer: '기존 답', category: r.category, hint: '기존 힌트', explanation: '기존 설명', steps: [], published: true }));
  const custom = { id: 'custom', type: 'word', prompt: '교사 추가 문제', answer: '답', category: '비음화', hint: '힌트', explanation: '설명', steps: [], published: true };
  await bucket.put('app.json', JSON.stringify({ teacher, classes: [], problems: [...old, custom], results: [] }));
  const result = { category: '비음화', problemId: 'old-1', firstCorrect: true, hintUsed: false, at: 123 };
  await bucket.put('results/existing.json', JSON.stringify(result));
  const env = { BUCKET: bucket, OWNER_EMAIL: 'owner@example.com' };
  const response = await worker.fetch(new Request('https://example.com/api/problems'), env);
  assert.equal(response.status, 200);
  const prompts = (await response.json()).problems.map(p => p.prompt);
  assert.ok(replacements.every(r => prompts.includes(r.prompt) && !prompts.includes(r.oldPrompt)));
  assert.ok(prompts.includes(custom.prompt));
  const stored = JSON.parse(bucket.items.get('app.json'));
  assert.equal(stored.contentVersion, 2);
  assert.deepEqual(stored.teacher, teacher);
  assert.ok(old.every(p => stored.problems.find(x => x.id === p.id)?.published === false));
  assert.equal(bucket.items.get('results/existing.json'), JSON.stringify(result));
  await worker.fetch(new Request('https://example.com/api/problems'), env);
  assert.equal(JSON.parse(bucket.items.get('app.json')).problems.length, old.length * 2 + 1);
});

