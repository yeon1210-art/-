const assets = __ASSETS__;
const seed = __SEED__;
const conceptQuiz = __CONCEPT__;
const replacements = __REPLACEMENTS__;
const categories = ['음절 끝소리 규칙', '비음화', '유음화', '된소리되기', '구개음화', '모음 탈락', '거센소리되기', 'ㄴ 첨가'];
const summaryCategories = [...categories, '음운의 개념', ...conceptQuiz.slice(1).map(quiz => `개념 · ${quiz.title}`)];
const encoder = new TextEncoder();

function reply(value, status = 200, extra = {}) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra } });
}
function fail(message, status = 400) { return reply({ error: message }, status); }
async function body(req) { const text = await req.text(); if (text.length > 100000) throw new Error('요청이 너무 큽니다.'); return text ? JSON.parse(text) : {}; }
function normalize(v) { return String(v || '').normalize('NFC').replace(/[\[\]\s]/g, ''); }
function same(a, b) { return normalize(a) === normalize(b); }
function cookie(req, name) { return (req.headers.get('cookie') || '').split(';').map(x => x.trim().split('=')).find(x => x[0] === name)?.[1]; }
function id() { return crypto.randomUUID(); }
function randomHex(bytes = 24) { return [...crypto.getRandomValues(new Uint8Array(bytes))].map(x => x.toString(16).padStart(2, '0')).join(''); }
async function getJson(bucket, key) { const obj = await bucket.get(key); return obj ? JSON.parse(await obj.text()) : null; }
async function putJson(bucket, key, value) { await bucket.put(key, JSON.stringify(value), { httpMetadata: { contentType: 'application/json' } }); }
async function load(bucket) {
  const data = await getJson(bucket, 'app.json');
  if (!data) return structuredClone(seed);
  if ((data.contentVersion || 0) < 2) {
    for (const replacement of replacements) {
      const previous = data.problems.filter(p => p.type === 'word' && p.prompt === replacement.oldPrompt);
      if (!previous.length) continue;
      previous.forEach(p => { p.published = false; });
      if (!data.problems.some(p => p.type === 'word' && p.prompt === replacement.prompt)) {
        const { oldPrompt, ...fields } = replacement;
        data.problems.push({ id: id(), type: 'word', ...fields, steps: [], published: true });
      }
    }
    data.contentVersion = 2;
    await putJson(bucket, 'app.json', data);
  }
  return data;
}
async function hashPassword(password, salt = randomHex(16)) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: 200000, hash: 'SHA-256' }, key, 256);
  return { salt, hash: [...new Uint8Array(bits)].map(x => x.toString(16).padStart(2, '0')).join('') };
}
async function verifyPassword(password, stored) {
  const h = (await hashPassword(password, stored.salt)).hash;
  if (h.length !== stored.hash.length) return false;
  let diff = 0; for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ stored.hash.charCodeAt(i);
  return diff === 0;
}
async function isTeacher(req, bucket) {
  const token = cookie(req, 'teacher'); if (!token) return false;
  const session = await getJson(bucket, `sessions/${token}`);
  return !!session && session.expires > Date.now();
}
function isOwner(req, env) {
  const email = req.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  return !!email && !!env.OWNER_EMAIL && email === env.OWNER_EMAIL.trim().toLowerCase();
}
function publicProblem(p) { return { id: p.id, type: p.type, prompt: p.prompt, stepCount: p.steps.length }; }
function validProblem(b) {
  if (!['word', 'process'].includes(b.type)) return '문제 유형을 선택하세요.';
  if (!categories.includes(b.category)) return '음운 변동 유형을 선택하세요.';
  for (const key of ['prompt', 'answer', 'hint', 'explanation']) if (typeof b[key] !== 'string' || !b[key].trim()) return `${key} 항목을 입력하세요.`;
  if (b.type === 'process' && (!Array.isArray(b.steps) || !b.steps.length || b.steps.some(s => !s.pronunciation || !categories.includes(s.rule)))) return '발음 과정의 단계와 규칙을 입력하세요.';
  return null;
}
async function listResults(bucket) {
  let cursor; const rows = [];
  do {
    const list = await bucket.list({ prefix: 'results/', cursor });
    for (const item of list.objects) { const row = await getJson(bucket, item.key); if (row) rows.push(row); }
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  return rows;
}
async function teacherData(bucket, data) {
  const results = await listResults(bucket);
  const summary = summaryCategories.map(category => {
      const rows = results.filter(r => r.category === category);
      return { category, attempts: rows.length, firstCorrect: rows.filter(r => r.firstCorrect).length, hintUsed: rows.filter(r => r.hintUsed).length };
    });
  return { username: data.teacher.username, problems: data.problems, summary };
}
async function handle(req, env) {
  const url = new URL(req.url), route = `${req.method} ${url.pathname}`, bucket = env.BUCKET;
  if (!bucket) return fail('서버 저장소가 연결되지 않았습니다.', 503);
  const data = await load(bucket);
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && req.headers.get('origin') && new URL(req.headers.get('origin')).origin !== url.origin) return fail('허용되지 않은 요청입니다.', 403);
  if (route === 'GET /api/status') return reply({ setupNeeded: !data.teacher, setupAllowed: !data.teacher && isOwner(req, env), teacher: await isTeacher(req, bucket), categories });
  if (route === 'POST /api/setup') {
    if (data.teacher) return fail('이미 교사 계정이 있습니다.', 409);
    if (!isOwner(req, env)) return fail('사이트 소유자 로그인 후 설정할 수 있습니다.', 403);
    const b = await body(req);
    if (typeof b.password !== 'string' || b.password.length < 12) return fail('비밀번호는 12자 이상으로 입력하세요.');
    data.teacher = { username: String(b.username || 'teacher').trim(), ...await hashPassword(b.password) };
    await putJson(bucket, 'app.json', data); return reply({ ok: true });
  }
  if (route === 'POST /api/login') {
    const b = await body(req);
    if (!data.teacher || b.username !== data.teacher.username || !await verifyPassword(String(b.password || ''), data.teacher)) return fail('계정이나 비밀번호를 확인하세요.', 401);
    const token = randomHex(32);
    await putJson(bucket, `sessions/${token}`, { expires: Date.now() + 8 * 60 * 60 * 1000 });
    return reply({ ok: true }, 200, { 'set-cookie': `teacher=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` });
  }
  if (route === 'POST /api/logout') {
    const token = cookie(req, 'teacher'); if (token) await bucket.delete(`sessions/${token}`);
    return reply({ ok: true }, 200, { 'set-cookie': 'teacher=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0' });
  }
  if (route === 'GET /api/problems') return reply({ problems: data.problems.filter(p => p.published).map(publicProblem) });
  if (route === 'GET /api/concept') return reply({ quizzes: conceptQuiz.map(({ id, title, intro, paragraphs }) => ({ id, title, intro, paragraphs: paragraphs.map(({ chunks }) => ({ chunks })) })) });
  if (route === 'POST /api/concept/check') {
    const b = await body(req);
    const quiz = conceptQuiz.find(item => item.id === b.quizId);
    if (!quiz || !['first', 'second'].includes(b.stage) || !Array.isArray(b.answers) || b.answers.length !== quiz.answers.length) return fail('빈칸의 답을 확인하세요.');
    if (b.stage === 'second') {
      const attempt = await getJson(bucket, `attempts/${b.attemptToken}`);
      if (!attempt || attempt.problemId !== quiz.id || attempt.expires < Date.now()) return fail('첫 답부터 다시 제출하세요.');
      await bucket.delete(`attempts/${b.attemptToken}`);
    }
    const incorrectIndices = quiz.answers.flatMap((answer, i) => same(b.answers[i], answer) ? [] : [i]);
    const correct = incorrectIndices.length === 0;
    if (b.stage === 'first' && !correct) {
      const attemptToken = randomHex();
      await putJson(bucket, `attempts/${attemptToken}`, { problemId: quiz.id, expires: Date.now() + 60 * 60 * 1000 });
      const initials = quiz.paragraphs.flatMap(paragraph => paragraph.initials);
      const initialHints = incorrectIndices.map(index => ({ index, initials: initials[index] }));
      return reply({ correct: false, reveal: false, incorrectIndices, initialHints, attemptToken });
    }
    await putJson(bucket, `results/open/${id()}`, { category: quiz.id === 'phoneme-basics' ? '음운의 개념' : `개념 · ${quiz.title}`, problemId: quiz.id, firstCorrect: b.stage === 'first' && correct, hintUsed: b.stage === 'second', at: Date.now() });
    return reply({ correct, reveal: true, answers: quiz.answers, explanation: quiz.explanation });
  }
  if (route === 'POST /api/cards') {
    const b = await body(req), p = data.problems.find(x => x.id === b.problemId && x.published && x.type === 'process');
    if (!p) return fail('문제를 찾을 수 없습니다.', 404);
    const cards = [...p.steps]; for (let i = cards.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cards[i], cards[j]] = [cards[j], cards[i]]; }
    return reply({ cards });
  }
  if (route === 'POST /api/check') {
    const b = await body(req), p = data.problems.find(x => x.id === b.problemId && x.published);
    if (!p) return fail('문제를 찾을 수 없습니다.', 404);
    if (!['first', 'second'].includes(b.stage)) return fail('풀이 단계를 확인하세요.');
    let attempt;
    if (b.stage === 'second') {
      attempt = await getJson(bucket, `attempts/${b.attemptToken}`);
      if (!attempt || attempt.problemId !== p.id || attempt.expires < Date.now()) return fail('첫 답부터 다시 제출하세요.');
      await bucket.delete(`attempts/${b.attemptToken}`);
    }
    const answerCorrect = same(b.answer, p.answer);
    const stepsCorrect = p.type === 'word' || (Array.isArray(b.steps) && b.steps.length === p.steps.length && b.steps.every((s, i) => same(s.pronunciation, p.steps[i].pronunciation) && s.rule === p.steps[i].rule));
    const correct = answerCorrect && stepsCorrect;
    if (b.stage === 'first' && !correct) {
      const attemptToken = randomHex();
      await putJson(bucket, `attempts/${attemptToken}`, { problemId: p.id, expires: Date.now() + 60 * 60 * 1000 });
      return reply({ correct: false, hint: p.hint, reveal: false, attemptToken });
    }
    await putJson(bucket, `results/open/${id()}`, { category: p.category, problemId: p.id, firstCorrect: b.stage === 'first' && correct, hintUsed: b.stage === 'second' || !!b.cardUsed, at: Date.now() });
    const conceptDefinition = conceptQuiz.find(quiz => quiz.title === p.category)?.definition || '';
    return reply({ correct, reveal: true, answer: p.answer, category: p.category, conceptDefinition, explanation: p.explanation, steps: p.steps });
  }
  if (!await isTeacher(req, bucket)) return fail('교사 로그인이 필요합니다.', 401);
  if (route === 'GET /api/teacher') return reply(await teacherData(bucket, data));
  if (route === 'POST /api/problems' || (req.method === 'PUT' && /^\/api\/problems\/[^/]+$/.test(url.pathname))) {
    const b = await body(req), message = validProblem(b); if (message) return fail(message);
    const p = { id: route === 'POST /api/problems' ? id() : url.pathname.split('/').pop(), type: b.type, prompt: b.prompt.trim(), answer: b.answer.trim(), category: b.category, hint: b.hint.trim(), explanation: b.explanation.trim(), steps: b.type === 'process' ? b.steps.map(s => ({ pronunciation: s.pronunciation.trim(), rule: s.rule })) : [], published: !!b.published };
    const index = data.problems.findIndex(x => x.id === p.id);
    if (route !== 'POST /api/problems' && index < 0) return fail('문제를 찾을 수 없습니다.', 404);
    if (index < 0) data.problems.push(p); else data.problems[index] = p;
    await putJson(bucket, 'app.json', data); return reply(p, index < 0 ? 201 : 200);
  }
  return fail('찾을 수 없습니다.', 404);
}
export default {
  async fetch(req, env) {
    const pathname = new URL(req.url).pathname;
    if (pathname === '/' || pathname === '/app.js' || pathname === '/style.css') {
      const [value, type] = pathname === '/' ? [assets.html, 'text/html'] : pathname === '/app.js' ? [assets.js, 'text/javascript'] : [assets.css, 'text/css'];
      return new Response(value, { headers: { 'content-type': `${type}; charset=utf-8`, 'x-content-type-options': 'nosniff' } });
    }
    if (!pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try { return await handle(req, env); } catch (e) { return fail(e.message || '요청을 처리하지 못했습니다.'); }
  }
};

