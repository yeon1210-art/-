const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

test('교사 설정부터 학생 풀이와 반별 집계까지', async () => {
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
    assert.match(await home.text(), /소리 탐험실/);
    assert.equal((await fetch(`http://127.0.0.1:${port}/app.js`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/style.css`)).status, 200);
    assert.equal((await request('/setup', 'POST', { token, username: 'teacher', password: 'very-strong-password' })).status, 200);
    assert.equal((await request('/login', 'POST', { username: 'teacher', password: 'very-strong-password' })).status, 200);
    const cls = (await request('/classes', 'POST', { name: '2학년 3반' })).body;
    const teacher = (await request('/teacher')).body;
    const word = teacher.problems.find(p => p.prompt === '국밥');
    const process = teacher.problems.find(p => p.type === 'process');
    const edited = (await request(`/problems/${word.id}`, 'PUT', { ...word, hint: '받침 뒤의 첫소리를 살펴보세요.' })).body;
    assert.equal(edited.hint, '받침 뒤의 첫소리를 살펴보세요.');
    assert.equal((await request('/join', 'POST', { code: cls.code })).body.problems.length, teacher.problems.length);
    const wrong = (await request('/check', 'POST', { code: cls.code, problemId: word.id, stage: 'first', answer: '국밥' })).body;
    assert.equal(wrong.reveal, false); assert.ok(wrong.hint); assert.ok(wrong.attemptToken);
    const solved = (await request('/check', 'POST', { code: cls.code, problemId: word.id, stage: 'second', attemptToken: wrong.attemptToken, answer: '국빱' })).body;
    assert.equal(solved.reveal, true); assert.equal(solved.correct, true);
    const cards = (await request('/cards', 'POST', { code: cls.code, problemId: process.id })).body.cards;
    assert.equal(cards.length, 3);
    const direct = (await request('/check', 'POST', { code: cls.code, problemId: process.id, stage: 'first', answer: '꼰닙', steps: process.steps })).body;
    assert.equal(direct.correct, true);
    const summary = (await request('/teacher')).body.summary[cls.id];
    assert.equal(summary.find(x => x.category === '된소리되기').attempts, 1);
    assert.equal(summary.find(x => x.category === 'ㄴ 첨가').firstCorrect, 1);
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
});

