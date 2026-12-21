const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const conceptQuiz = require('./concept-quiz.json');
const replacements = require('./pronunciation-replacements.json');

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'app.json');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const sessions = new Map();
const pendingAttempts = new Map();
const setupToken = crypto.randomBytes(24).toString('hex');
const categories = ['음절 끝소리 규칙', '비음화', '유음화', '된소리되기', '구개음화', '모음 탈락', '거센소리되기', 'ㄴ 첨가'];
const summaryCategories = [...categories, '음운의 개념', ...conceptQuiz.slice(1).map(quiz => `개념 · ${quiz.title}`)];

const seeds = [
  ['밖', '박', '음절 끝소리 규칙', '받침 ㅋ의 끝소리를 살펴보세요.', '음절 끝의 ㅋ이 ㄱ으로 발음됩니다.'],
  ['빛', '빋', '음절 끝소리 규칙', '받침 ㅊ의 끝소리를 살펴보세요.', '음절 끝의 ㅊ이 ㄷ으로 발음됩니다.'],
  ['국물', '궁물', '비음화', 'ㄱ과 그 뒤의 ㅁ을 살펴보세요.', 'ㅁ 앞의 ㄱ이 ㅇ으로 바뀝니다.'],
  ['먹는다', '멍는다', '비음화', 'ㄱ과 그 뒤의 ㄴ을 살펴보세요.', 'ㄴ 앞의 ㄱ이 ㅇ으로 바뀝니다.'],
  ['신라', '실라', '유음화', 'ㄴ과 그 뒤의 ㄹ을 살펴보세요.', 'ㄹ 앞의 ㄴ이 ㄹ로 바뀝니다.'],
  ['난로', '날로', '유음화', 'ㄴ과 그 뒤의 ㄹ을 살펴보세요.', 'ㄹ 앞의 ㄴ이 ㄹ로 바뀝니다.'],
  ['국밥', '국빱', '된소리되기', '받침 뒤에 오는 첫소리를 살펴보세요.', 'ㄱ 받침 뒤의 ㅂ이 ㅃ으로 발음됩니다.'],
  ['책상', '책쌍', '된소리되기', '받침 뒤에 오는 첫소리를 살펴보세요.', 'ㄱ 받침 뒤의 ㅅ이 ㅆ으로 발음됩니다.'],
  ['같이', '가치', '구개음화', 'ㅌ과 뒤의 ㅣ를 살펴보세요.', 'ㅌ이 ㅣ 앞에서 ㅊ으로 바뀝니다.'],
  ['굳이', '구지', '구개음화', 'ㄷ과 뒤의 ㅣ를 살펴보세요.', 'ㄷ이 ㅣ 앞에서 ㅈ으로 바뀝니다.'],
  ['쓰- + -어', '써', '모음 탈락', '어간 끝 모음과 어미 첫 모음을 살펴보세요.', '쓰-와 -어가 결합할 때 ㅡ가 탈락합니다.'],
  ['가- + -아서', '가서', '모음 탈락', '이어지는 두 ㅏ를 살펴보세요.', '같은 모음 ㅏ가 이어질 때 하나가 탈락합니다.'],
  ['좋고', '조코', '거센소리되기', 'ㅎ과 뒤의 ㄱ을 살펴보세요.', 'ㅎ과 ㄱ이 합쳐져 ㅋ으로 발음됩니다.'],
  ['많다', '만타', '거센소리되기', 'ㅎ과 뒤의 ㄷ을 살펴보세요.', 'ㅎ과 ㄷ이 합쳐져 ㅌ으로 발음됩니다.'],
  ['한여름', '한녀름', 'ㄴ 첨가', '합성어의 두 부분이 만나는 곳을 살펴보세요.', '한과 여름이 결합할 때 ㄴ이 첨가됩니다.'],
  ['솜이불', '솜니불', 'ㄴ 첨가', '합성어의 두 부분이 만나는 곳을 살펴보세요.', '솜과 이불이 결합할 때 ㄴ이 첨가됩니다.']
];
function freshData() {
  return {
    contentVersion: 2,
    teacher: null,
    classes: [],
    problems: [
      ...seeds.map(([oldPrompt, oldAnswer, oldCategory, oldHint, oldExplanation]) => {
        const replacement = replacements.find(item => item.oldPrompt === oldPrompt);
        const { prompt, answer, category, hint, explanation } = replacement || { prompt: oldPrompt, answer: oldAnswer, category: oldCategory, hint: oldHint, explanation: oldExplanation };
        return { id: crypto.randomUUID(), type: 'word', prompt, answer, category, hint, explanation, steps: [], published: true };
      }),
      { id: crypto.randomUUID(), type: 'process', prompt: '꽃잎', answer: '꼰닙', category: 'ㄴ 첨가', hint: '두 형태소가 만나는 자리와 받침 뒤의 소리를 살펴보세요.', explanation: '음절 끝소리 규칙, ㄴ 첨가, 비음화가 차례로 일어납니다.', steps: [
        { pronunciation: '꼳입', rule: '음절 끝소리 규칙' },
        { pronunciation: '꼳닙', rule: 'ㄴ 첨가' },
        { pronunciation: '꼰닙', rule: '비음화' }
      ], published: true }
    ],
    results: []
  };
}
function loadData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    const data = freshData();
    saveData(data);
    return data;
  }
  const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if ((data.contentVersion || 0) < 2) {
    for (const replacement of replacements) {
      const previous = data.problems.filter(p => p.type === 'word' && p.prompt === replacement.oldPrompt);
      if (!previous.length) continue;
      previous.forEach(p => { p.published = false; });
      if (!data.problems.some(p => p.type === 'word' && p.prompt === replacement.prompt)) {
        const { oldPrompt, ...fields } = replacement;
        data.problems.push({ id: crypto.randomUUID(), type: 'word', ...fields, steps: [], published: true });
      }
    }
    data.contentVersion = 2;
    saveData(data);
  }
  return data;
}
function saveData(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}
let db = loadData();
function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}
function error(res, code, message) { json(res, code, { error: message }); }
function readBody(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', chunk => {
      text += chunk;
      if (text.length > 100000) { reject(new Error('요청이 너무 큽니다.')); req.destroy(); }
    });
    req.on('end', () => { try { resolve(text ? JSON.parse(text) : {}); } catch { reject(new Error('JSON 형식이 올바르지 않습니다.')); } });
    req.on('error', reject);
  });
}
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, stored) {
  const actual = Buffer.from(hashPassword(password, stored.salt).hash, 'hex');
  const expected = Buffer.from(stored.hash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim().split('=').map(decodeURIComponent)).filter(x => x.length === 2));
}
function teacher(req) { const token = cookies(req).teacher; return token && sessions.get(token)?.expires > Date.now(); }
function requireTeacher(req, res) { if (!teacher(req)) { error(res, 401, '교사 로그인이 필요합니다.'); return false; } return true; }
function publicProblem(p) { return { id: p.id, type: p.type, prompt: p.prompt, stepCount: p.steps.length }; }
function norm(v) { return String(v || '').normalize('NFC').replace(/[\[\]\s]/g, ''); }
function same(a, b) { return norm(a) === norm(b); }
function resultSummary() {
  const relevant = db.results;
  return summaryCategories.map(category => {
    const rows = relevant.filter(r => r.category === category);
    return { category, attempts: rows.length, firstCorrect: rows.filter(r => r.firstCorrect).length, hintUsed: rows.filter(r => r.hintUsed).length };
  });
}
function validProblem(b) {
  if (!['word', 'process'].includes(b.type)) return '문제 유형을 선택하세요.';
  if (!categories.includes(b.category)) return '음운 변동 유형을 선택하세요.';
  for (const key of ['prompt', 'answer', 'hint', 'explanation']) if (typeof b[key] !== 'string' || !b[key].trim()) return `${key} 항목을 입력하세요.`;
  if (b.type === 'process' && (!Array.isArray(b.steps) || !b.steps.length || b.steps.some(s => !s.pronunciation || !categories.includes(s.rule)))) return '발음 과정의 단계와 규칙을 입력하세요.';
  return null;
}
function serveStatic(url, res) {
  const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
  if (!files[url]) return error(res, 404, '찾을 수 없습니다.');
  const [file, mime] = files[url];
  res.writeHead(200, { 'Content-Type': `${mime}; charset=utf-8`, 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(path.join(ROOT, 'public', file)).pipe(res);
}
async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (!url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
  if (['POST', 'PUT', 'DELETE'].includes(req.method) && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return error(res, 403, '허용되지 않은 요청입니다.');
  try {
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /api/status') return json(res, 200, { setupNeeded: !db.teacher, teacher: !!teacher(req), categories });
    if (route === 'POST /api/setup') {
      if (db.teacher) return error(res, 409, '이미 교사 계정이 있습니다.');
      const b = await readBody(req);
      if (b.token !== setupToken) return error(res, 403, '설정 코드가 올바르지 않습니다.');
      if (typeof b.password !== 'string' || b.password.length < 12) return error(res, 400, '비밀번호는 12자 이상으로 입력하세요.');
      db.teacher = { username: String(b.username || 'teacher').trim(), ...hashPassword(b.password) };
      saveData(db); return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/login') {
      const b = await readBody(req);
      if (!db.teacher || b.username !== db.teacher.username || !verifyPassword(String(b.password || ''), db.teacher)) return error(res, 401, '계정이나 비밀번호를 확인하세요.');
      const token = crypto.randomBytes(32).toString('hex');
      sessions.set(token, { expires: Date.now() + 8 * 60 * 60 * 1000 });
      res.setHeader('Set-Cookie', `teacher=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
      return json(res, 200, { ok: true });
    }
    if (route === 'POST /api/logout') { sessions.delete(cookies(req).teacher); res.setHeader('Set-Cookie', 'teacher=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return json(res, 200, { ok: true }); }
    if (route === 'GET /api/problems') return json(res, 200, { problems: db.problems.filter(p => p.published).map(publicProblem) });
    if (route === 'GET /api/concept') return json(res, 200, { quizzes: conceptQuiz.map(({ id, title, intro, paragraphs }) => ({ id, title, intro, paragraphs: paragraphs.map(({ chunks }) => ({ chunks })) })) });
    if (route === 'POST /api/concept/check') {
      const b = await readBody(req);
      const quiz = conceptQuiz.find(item => item.id === b.quizId);
      if (!quiz || !['first', 'second'].includes(b.stage) || !Array.isArray(b.answers) || b.answers.length !== quiz.answers.length) return error(res, 400, '빈칸의 답을 확인하세요.');
      if (b.stage === 'second') {
        const attempt = pendingAttempts.get(b.attemptToken);
        if (!attempt || attempt.problemId !== quiz.id || attempt.expires < Date.now()) return error(res, 400, '첫 답부터 다시 제출하세요.');
        pendingAttempts.delete(b.attemptToken);
      }
      const incorrectIndices = quiz.answers.flatMap((answer, i) => same(b.answers[i], answer) ? [] : [i]);
      const correct = incorrectIndices.length === 0;
      if (b.stage === 'first' && !correct) {
        const attemptToken = crypto.randomBytes(24).toString('hex');
        pendingAttempts.set(attemptToken, { problemId: quiz.id, expires: Date.now() + 60 * 60 * 1000 });
        const initials = quiz.paragraphs.flatMap(paragraph => paragraph.initials);
        const initialHints = incorrectIndices.map(index => ({ index, initials: initials[index] }));
        return json(res, 200, { correct: false, reveal: false, incorrectIndices, initialHints, attemptToken });
      }
      db.results.push({ category: quiz.id === 'phoneme-basics' ? '음운의 개념' : `개념 · ${quiz.title}`, problemId: quiz.id, firstCorrect: b.stage === 'first' && correct, hintUsed: b.stage === 'second', at: Date.now() });
      saveData(db);
      return json(res, 200, { correct, reveal: true, answers: quiz.answers, explanation: quiz.explanation });
    }
    if (route === 'POST /api/cards') {
      const b = await readBody(req); const p = db.problems.find(x => x.id === b.problemId && x.published && x.type === 'process');
      if (!p) return error(res, 404, '문제를 찾을 수 없습니다.');
      const cards = [...p.steps];
      for (let i = cards.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [cards[i], cards[j]] = [cards[j], cards[i]]; }
      return json(res, 200, { cards });
    }
    if (route === 'POST /api/check') {
      const b = await readBody(req); const p = db.problems.find(x => x.id === b.problemId && x.published);
      if (!p) return error(res, 404, '문제를 찾을 수 없습니다.');
      const first = b.stage === 'first'; const second = b.stage === 'second';
      if (!first && !second) return error(res, 400, '풀이 단계를 확인하세요.');
      let attempt;
      if (second) {
        attempt = pendingAttempts.get(b.attemptToken);
        if (!attempt || attempt.problemId !== p.id || attempt.expires < Date.now()) return error(res, 400, '첫 답부터 다시 제출하세요.');
        pendingAttempts.delete(b.attemptToken);
      }
      const answerCorrect = same(b.answer, p.answer);
      const stepsCorrect = p.type === 'word' ? true : Array.isArray(b.steps) && b.steps.length === p.steps.length && b.steps.every((s, i) => same(s.pronunciation, p.steps[i].pronunciation) && s.rule === p.steps[i].rule);
      const correct = answerCorrect && stepsCorrect;
      if (first && !correct) {
        const attemptToken = crypto.randomBytes(24).toString('hex');
        pendingAttempts.set(attemptToken, { problemId: p.id, expires: Date.now() + 60 * 60 * 1000 });
        return json(res, 200, { correct: false, hint: p.hint, reveal: false, attemptToken });
      }
      db.results.push({ category: p.category, problemId: p.id, firstCorrect: first && correct, hintUsed: !first || !!b.cardUsed, at: Date.now() });
      saveData(db);
      const conceptDefinition = conceptQuiz.find(quiz => quiz.title === p.category)?.definition || '';
      return json(res, 200, { correct, reveal: true, answer: p.answer, category: p.category, conceptDefinition, explanation: p.explanation, steps: p.steps });
    }
    if (route === 'GET /api/teacher') {
      if (!requireTeacher(req, res)) return;
      return json(res, 200, { username: db.teacher.username, problems: db.problems, summary: resultSummary() });
    }
    if (route === 'POST /api/problems' || (req.method === 'PUT' && /^\/api\/problems\/[^/]+$/.test(url.pathname))) {
      if (!requireTeacher(req, res)) return;
      const b = await readBody(req); const problemError = validProblem(b);
      if (problemError) return error(res, 400, problemError);
      const p = { id: route === 'POST /api/problems' ? crypto.randomUUID() : url.pathname.split('/').pop(), type: b.type, prompt: b.prompt.trim(), answer: b.answer.trim(), category: b.category, hint: b.hint.trim(), explanation: b.explanation.trim(), steps: b.type === 'process' ? b.steps.map(s => ({ pronunciation: s.pronunciation.trim(), rule: s.rule })) : [], published: !!b.published };
      const index = db.problems.findIndex(x => x.id === p.id);
      if (route !== 'POST /api/problems' && index < 0) return error(res, 404, '문제를 찾을 수 없습니다.');
      if (index < 0) db.problems.push(p); else db.problems[index] = p;
      saveData(db); return json(res, index < 0 ? 201 : 200, p);
    }
    return error(res, 404, '찾을 수 없습니다.');
  } catch (e) { return error(res, 400, e.message || '요청을 처리하지 못했습니다.'); }
}
if (require.main === module) {
  http.createServer(handler).listen(PORT, HOST, () => {
    console.log(`음운 탐구 앱: http://${HOST}:${PORT}`);
    if (!db.teacher) console.log(`교사 계정 설정 코드: ${setupToken}`);
  });
}
module.exports = { handler, freshData, norm, same, validProblem };

