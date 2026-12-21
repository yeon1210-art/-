const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const conceptSeed = require('../concept-quiz.json');
const replacements = require('../pronunciation-replacements.json');

test('교사 설정부터 학생 바로 풀이와 전체 집계까지', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eumun-test-'));
  const port = 31000 + Math.floor(Math.random() * 10000);
  const child = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATA_DIR: dir, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const ready = new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { output += chunk.toString(); if (output.includes('교사 계정 설정 코드:')) resolve(); });
    child.on('error', reject);
    child.on('exit', code => reject(new Error(`server exited ${code}: ${output}`)));
  });
  try {
    await ready;
    const base = `http://127.0.0.1:${port}/api`;
    let cookie = '';
    async function request(route, method = 'GET', body) {
      const r = await fetch(base + route, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      return { status: r.status, body: await r.json() };
    }
    const token = output.match(/교사 계정 설정 코드: ([a-f0-9]+)/)[1];
    const home = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /음운 변동을 알아보자!/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/app.js`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/style.css`)).status, 200);
    assert.equal((await request('/setup', 'POST', { token, username: 'teacher', password: 'very-strong-password' })).status, 200);
    assert.equal((await request('/login', 'POST', { username: 'teacher', password: 'very-strong-password' })).status, 200);
    const teacher = (await request('/teacher')).body;
    const word = teacher.problems.find(p => p.prompt === '식당');
    const process = teacher.problems.find(p => p.type === 'process');
    const edited = (await request(`/problems/${word.id}`, 'PUT', { ...word, hint: '받침 뒤의 첫소리를 살펴보세요.' })).body;
    assert.equal(edited.hint, '받침 뒤의 첫소리를 살펴보세요.');
    const publicProblems = (await request('/problems')).body.problems;
    assert.equal(publicProblems.length, teacher.problems.length);
    assert.ok(replacements.every(r => publicProblems.some(p => p.prompt === r.prompt) && !publicProblems.some(p => p.prompt === r.oldPrompt)));
    assert.equal(publicProblems.find(p => p.id === word.id).category, undefined);
    const wrong = (await request('/check', 'POST', { problemId: word.id, stage: 'first', answer: '식당' })).body;
    assert.equal(wrong.reveal, false); assert.ok(wrong.hint); assert.ok(wrong.attemptToken);
    const solved = (await request('/check', 'POST', { problemId: word.id, stage: 'second', attemptToken: wrong.attemptToken, answer: '식땅' })).body;
    assert.equal(solved.reveal, true); assert.equal(solved.correct, true);
    assert.equal(solved.category, '된소리되기');
    assert.match(solved.conceptDefinition, /예사소리.*된소리/);
    const cards = (await request('/cards', 'POST', { problemId: process.id })).body.cards;
    assert.equal(cards.length, 3);
    const direct = (await request('/check', 'POST', { problemId: process.id, stage: 'first', answer: '꼰닙', steps: process.steps })).body;
    assert.equal(direct.correct, true);
    assert.match(direct.conceptDefinition, /ㄴ 소리가 덧나는/);
    assert.ok(conceptSeed.slice(1).every(quiz => quiz.definition));
    const concept = (await request('/concept')).body;
    assert.equal(concept.quizzes.length, 9);
    assert.deepEqual(concept.quizzes.slice(1).map(q => q.title), teacher.summary.slice(0, 8).map(x => x.category));
    assert.ok(concept.quizzes.every(q => q.answers === undefined && q.explanation === undefined && q.paragraphs.every(p => p.initials === undefined)));
    const conceptWrong = (await request('/concept/check', 'POST', { quizId: 'phoneme-basics', stage: 'first', answers: ['소리의', '가장', '큰', '자음', '모음', '자음', '모음'] })).body;
    assert.equal(conceptWrong.reveal, false);
    assert.deepEqual(conceptWrong.incorrectIndices, [2]);
    assert.deepEqual(conceptWrong.initialHints, [{ index: 2, initials: 'ㅈㄱ' }]);
    const conceptSolved = (await request('/concept/check', 'POST', { quizId: 'phoneme-basics', stage: 'second', attemptToken: conceptWrong.attemptToken, answers: ['소리의', '가장', '작은', '자음', '모음', '자음', '모음'] })).body;
    assert.equal(conceptSolved.reveal, true);
    assert.equal(conceptSolved.correct, true);
    assert.equal(conceptSolved.answers[2], '작은');
    for (const quiz of conceptSeed.slice(1)) {
      const result = (await request('/concept/check', 'POST', { quizId: quiz.id, stage: 'first', answers: quiz.answers })).body;
      assert.equal(result.correct, true, quiz.title);
      assert.equal(result.reveal, true, quiz.title);
    }
    const summary = (await request('/teacher')).body.summary;
    assert.equal(summary.find(x => x.category === '된소리되기').attempts, 1);
    assert.equal(summary.find(x => x.category === 'ㄴ 첨가').firstCorrect, 1);
    assert.equal(summary.find(x => x.category === '음운의 개념').attempts, 1);
    assert.equal(summary.find(x => x.category === '음운의 개념').hintUsed, 1);
    assert.ok(conceptSeed.slice(1).every(q => summary.find(x => x.category === `개념 · ${q.title}`).attempts === 1));
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});

