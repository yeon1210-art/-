const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const state = { page: 'student', studentMode: 'concept', status: null, joined: null, selected: null, phase: 'first', hint: '', result: null, attemptToken: null, cardOpen: false, cardOrder: [], cardChoices: [], concepts: [], conceptSelected: null, conceptAttempts: {}, conceptCompleted: new Set(), grown: new Set(), teacher: null, editId: null, activeTab: 'problems', completed: new Set() };
async function api(path, method = 'GET', body) {
  const response = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청에 실패했습니다.');
  return data;
}
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3500); }
function jellySvg(mood = 'hello') {
  const cheering = mood === 'correct';
  const mouth = mood === 'thinking'
    ? '<path d="M102 78q10-7 20 0" fill="none" stroke="#493b3b" stroke-width="3.5" stroke-linecap="round"/>'
    : mood === 'encourage'
      ? '<path d="M101 77q11 8 22 0" fill="none" stroke="#493b3b" stroke-width="3.5" stroke-linecap="round"/>'
      : '<path d="M100 73q12 16 25 0" fill="none" stroke="#493b3b" stroke-width="4" stroke-linecap="round"/>';
  return `<svg class="jelly-svg" viewBox="0 0 220 210" role="img" aria-label="${cheering ? '기뻐하는 ㄱ 말랑이' : mood === 'thinking' ? '생각하는 ㄱ 말랑이' : 'ㄱ 모양의 말랑이'}" xmlns="http://www.w3.org/2000/svg"><ellipse cx="132" cy="194" rx="59" ry="9" fill="#a56d851c"/><path d="M136 167q-12 15-11 21m45-20q9 14 10 21" fill="none" stroke="#b77b91" stroke-width="10" stroke-linecap="round"/><path d="${cheering ? 'M42 69Q17 43 18 27M180 92q24-25 24-43' : 'M42 74Q17 75 16 97M180 93q24-1 27 19'}" fill="none" stroke="#b77b91" stroke-width="9" stroke-linecap="round"/><path d="M55 61H155V153" fill="none" stroke="#eaa2ba" stroke-width="63" stroke-linecap="round" stroke-linejoin="round"/><path d="M55 59H155V151" fill="none" stroke="#ffb7ce" stroke-width="58" stroke-linecap="round" stroke-linejoin="round"/><path d="M43 42q36-14 69-7" fill="none" stroke="#fff2f7" stroke-width="8" stroke-linecap="round" opacity=".78"/><circle cx="91" cy="58" r="4.6" fill="#493b3b"/><circle cx="134" cy="58" r="4.6" fill="#493b3b"/><ellipse cx="75" cy="70" rx="10" ry="6" fill="#ee85a5" opacity=".72"/><ellipse cx="149" cy="70" rx="9" ry="6" fill="#ee85a5" opacity=".72"/>${mouth}</svg>`;
}
function growthTotal() { return (state.joined?.problems.length || 0) + state.concepts.length; }
function growthScale() { return (0.55 + 0.65 * state.grown.size / Math.max(1, growthTotal())).toFixed(3); }
function growthMascot(mood) {
  return `<div class="growth-mascot ${mood === 'correct' ? 'grew' : ''}" style="--growth-scale:${growthScale()}" aria-label="말랑이 성장 ${state.grown.size}단계">${jellySvg(mood)}<span class="growth-count">정답 ${state.grown.size}개</span></div>`;
}
function updateMallangi() {
  const host = $('hero-mascot');
  host.style.setProperty('--growth-scale', growthScale());
  $('hero-growth').textContent = state.grown.size ? `정답 ${state.grown.size}개와 함께 자랐어!` : '정답을 맞히면 내가 자라!';
}
function growMallangi(key) {
  if (state.grown.has(key)) return;
  state.grown.add(key);
  updateMallangi();
}
function principle(category) {
  if (category === '모음 탈락') return { type: 'drop', name: '탈락', caption: '소리 하나가 작아지며 사라져요.' };
  if (category === '거센소리되기') return { type: 'combine', name: '축약', caption: '두 소리가 만나 하나로 합쳐져요.' };
  if (category === 'ㄴ 첨가') return { type: 'add', name: '첨가', caption: '없던 소리가 새롭게 나타나요.' };
  return { type: 'replace', name: '교체', caption: '한 소리가 다른 소리로 바뀌어요.' };
}
function principleScene(category) {
  const item = principle(category);
  const blobs = item.type === 'combine'
    ? '<span class="mini-jelly"></span><span class="mini-jelly"></span><span class="scene-arrow">→</span><span class="mini-jelly"></span>'
    : item.type === 'add'
      ? '<span class="mini-jelly"></span><span class="scene-arrow">→</span><span class="mini-jelly"></span><span class="mini-jelly"></span>'
      : '<span class="mini-jelly"></span><span class="scene-arrow">→</span><span class="mini-jelly"></span>';
  return `<div class="principle-scene ${item.type}" role="img" aria-label="${item.name}: ${item.caption}">${blobs}<span class="scene-caption">${item.name} · ${item.caption}</span></div>`;
}
function highlightedChange(before, after) {
  const a = [...before], b = [...after];
  let first = 0, endA = a.length, endB = b.length;
  while (first < endA && first < endB && a[first] === b[first]) first++;
  while (endA > first && endB > first && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const mark = (parts, end) => `${esc(parts.slice(0, first).join(''))}<span class="sound-change">${esc(parts.slice(first, end).join('') || '∅')}</span>${esc(parts.slice(end).join(''))}`;
  return `<div class="change-strip" aria-label="소리 변화: ${esc(before)} → ${esc(after)}"><span>${mark(a, endA)}</span><span class="arrow" aria-hidden="true">→</span><span>${mark(b, endB)}</span></div>`;
}
function showPage(page) {
  state.page = page;
  $('student-view').hidden = page !== 'student'; $('teacher-view').hidden = page !== 'teacher';
  $('header-progress').hidden = page !== 'student';
  $('nav-student').classList.toggle('nav-active', page === 'student'); $('nav-teacher').classList.toggle('nav-active', page === 'teacher');
  if (page === 'teacher') refreshAuth();
}
function refreshAuth() {
  $('setup-panel').hidden = !state.status.setupNeeded;
  $('login-panel').hidden = state.status.setupNeeded || state.status.teacher;
  $('teacher-panel').hidden = !state.status.teacher;
  if (state.status.teacher) loadTeacher();
}
function renderCategories() {
  $('edit-category').innerHTML = state.status.categories.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
}
function renderProblems() {
  const problems = state.joined.problems;
  $('progress-label').textContent = `완료 ${state.completed.size} / ${state.joined.problems.length}`;
  $('header-progress').innerHTML = `나의 탐구 <strong>${state.completed.size + state.conceptCompleted.size} / ${problems.length + state.concepts.length}</strong>`;
  $('progress-fill').style.width = `${problems.length ? Math.round(state.completed.size / problems.length * 100) : 0}%`;
  $('problem-list').innerHTML = problems.map(p => `<button class="problem-item ${state.selected?.id === p.id ? 'active' : ''}" data-id="${esc(p.id)}"><span class="tag">${p.type === 'process' ? '과정 탐구' : '발음 예상'}</span><strong>${esc(p.prompt)}</strong>${state.completed.has(p.id) ? '<span class="done-mark" aria-label="완료">✓</span>' : ''}</button>`).join('') || '<p class="muted">아직 공개된 문제가 없습니다.</p>';
  document.querySelectorAll('.problem-item').forEach(b => b.onclick = () => selectProblem(b.dataset.id));
}
function selectProblem(id) {
  state.selected = state.joined.problems.find(p => p.id === id);
  state.phase = 'first'; state.hint = ''; state.result = null; state.attemptToken = null; state.cardOpen = false; state.cardOrder = []; state.cardChoices = [];
  renderProblems(); renderExercise();
}
function stepInputs(count) {
  return Array.from({ length: count }, (_, i) => `<div class="step-input"><span class="step-number">${i + 1}</span><input class="step-pronunciation" aria-label="${i + 1}단계 중간 발음" placeholder="${i + 1}단계 발음"><select class="step-rule" aria-label="${i + 1}단계 규칙"><option value="">적용 규칙 선택</option>${state.status.categories.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>`).join('');
}
function renderExercise() {
  const p = state.selected;
  if (!p) { $('exercise').innerHTML = '<h2>탐구할 단어를 기다리고 있어요.</h2>'; return; }
  const done = state.result;
  const intro = `<div class="topline"><span class="step-label">${p.type === 'process' ? '발음 과정 탐구' : '표준 발음 예상'}</span></div><h2>${esc(p.prompt)}</h2><p class="question-copy">${p.type === 'process' ? '최종 발음과 단계별 중간 발음·규칙을 적어 보세요.' : '이 단어의 표준 발음을 예상해 입력하세요.'}</p>`;
  const form = `<form id="answer-form"><div class="answer-form"><label class="sr-only" for="answer-input">표준 발음</label><input id="answer-input" placeholder="소리 나는 대로 적어 봐" autocomplete="off" required><button class="primary">${state.phase === 'first' ? '답 확인하기' : '한 번 더 확인하기'}</button></div>${p.type === 'process' ? `<div class="process-steps">${stepInputs(p.stepCount)}</div><button id="open-cards" type="button" class="secondary" style="margin-top:18px">${state.cardOpen ? '단계 카드 닫기' : '단계 카드 열기'}</button><div id="card-area"></div>` : ''}</form>`;
  const hint = state.hint ? `<div class="feedback hint-box">${jellySvg('thinking')}<div class="speech-bubble"><strong>말랑이의 힌트</strong>${esc(state.hint)}<br>변하는 자리를 살펴보고 한 번 더 답해 보자.</div></div>` : '';
  const result = done ? `<div class="result-box ${done.correct ? 'celebrate' : ''}"><div class="feedback">${growthMascot(done.correct ? 'correct' : 'encourage')}<div class="speech-bubble"><strong>${done.correct ? '찾았다! 소리가 변하는 순간이야.' : '좋은 시도야! 함께 소리를 살펴보자.'}</strong>${done.correct ? '정답을 맞혀 말랑이가 한 단계 자랐어!' : '변화 과정을 알면 다음에는 더 쉽게 찾을 수 있어.'}</div></div><span class="pill">${esc(done.category)}</span>${principleScene(done.category)}${highlightedChange(p.prompt, done.answer)}<div class="answer">표준 발음 [${esc(done.answer)}]</div><p>${esc(done.explanation)}</p>${done.steps?.length ? `<ol>${done.steps.map(s => `<li>[${esc(s.pronunciation)}] · ${esc(s.rule)}</li>`).join('')}</ol>` : ''}</div><button id="next-btn" class="secondary" style="margin-top:20px">다음 단어 보기</button>` : '';
  $('exercise').innerHTML = intro + (done ? result : form + hint);
  if (done?.conceptDefinition) $('exercise').querySelector('.pill').insertAdjacentHTML('afterend', `<div class="concept-review"><strong>개념 다시 보기</strong><p>${esc(done.conceptDefinition)}</p></div>`);
  if (!done) {
    $('answer-form').onsubmit = submitAnswer;
    if (p.type === 'process') { $('open-cards').onclick = () => { state.cardOpen = !state.cardOpen; renderCards(); $('open-cards').textContent = state.cardOpen ? '단계 카드 닫기' : '단계 카드 열기'; }; if (state.cardOpen) renderCards(); }
  } else $('next-btn').onclick = () => { const i = state.joined.problems.findIndex(x => x.id === p.id); selectProblem(state.joined.problems[(i + 1) % state.joined.problems.length].id); };
}
function renderCards() {
  const area = $('card-area'); if (!area) return;
  if (!state.cardOpen) { area.innerHTML = ''; return; }
  if (!state.cardChoices.length) { toast('카드 구성을 불러오는 중입니다.'); loadCards(); return; }
  area.innerHTML = `<div class="card-area"><strong>단계를 순서대로 놓아 보세요</strong><p class="muted">카드를 누르면 아래 순서에 놓입니다. 다시 누르면 돌아갑니다.</p><div class="cards">${state.cardChoices.map((c, i) => state.cardOrder.includes(i) ? '' : `<button type="button" class="card" data-card="${i}">[${esc(c.pronunciation)}] · ${esc(c.rule)}</button>`).join('')}</div><div class="card-order">${state.cardOrder.map((i, pos) => `<button type="button" class="card selected" data-undo="${i}">${pos + 1}. [${esc(state.cardChoices[i].pronunciation)}] · ${esc(state.cardChoices[i].rule)}</button>`).join('')}</div><p class="muted">카드를 모두 놓으면 답안 칸에 단계가 채워집니다.</p></div>`;
  area.querySelectorAll('[data-card]').forEach(b => b.onclick = () => { state.cardOrder.push(Number(b.dataset.card)); applyCards(); renderCards(); });
  area.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { state.cardOrder = state.cardOrder.filter(i => i !== Number(b.dataset.undo)); renderCards(); });
}
async function loadCards() {
  try { const data = await api('/cards', 'POST', { problemId: state.selected.id }); state.cardChoices = data.cards; renderCards(); } catch (e) { toast(e.message); }
}
function applyCards() {
  if (state.cardOrder.length !== state.selected.stepCount) return;
  const inputs = [...document.querySelectorAll('.step-pronunciation')], rules = [...document.querySelectorAll('.step-rule')];
  state.cardOrder.forEach((i, n) => { inputs[n].value = state.cardChoices[i].pronunciation; rules[n].value = state.cardChoices[i].rule; });
}
async function submitAnswer(event) {
  event.preventDefault(); const p = state.selected;
  const steps = p.type === 'process' ? [...document.querySelectorAll('.step-pronunciation')].map((input, i) => ({ pronunciation: input.value, rule: document.querySelectorAll('.step-rule')[i].value })) : [];
  if (p.type === 'process' && steps.some(s => !s.pronunciation || !s.rule)) return toast('모든 단계의 발음과 규칙을 입력하세요.');
  try {
    const answer = $('answer-input').value;
    const result = await api('/check', 'POST', { problemId: p.id, stage: state.phase, answer, steps, cardUsed: state.cardOpen, attemptToken: state.attemptToken });
    if (!result.reveal) {
      state.phase = 'second'; state.hint = result.hint; state.attemptToken = result.attemptToken;
      renderExercise(); $('answer-input').value = answer;
      if (p.type === 'process') {
        document.querySelectorAll('.step-pronunciation').forEach((input, i) => { input.value = steps[i].pronunciation; });
        document.querySelectorAll('.step-rule').forEach((input, i) => { input.value = steps[i].rule; });
      }
    }
    else { state.result = result; state.completed.add(p.id); if (result.correct) growMallangi(`word:${p.id}`); renderProblems(); renderExercise(); }
  } catch (e) { toast(e.message); }
}
function setStudentMode(mode) {
  state.studentMode = mode;
  $('word-panel').hidden = mode !== 'words';
  $('concept-panel').hidden = mode !== 'concept';
  for (const [name, id] of [['words', 'mode-words'], ['concept', 'mode-concept']]) {
    const button = $(id), active = mode === name;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  }
}
function selectConcept(id) {
  const current = state.conceptAttempts[state.conceptSelected];
  if (current && !current.result) current.draft = [...document.querySelectorAll('.concept-input')].map(input => input.value);
  state.conceptSelected = id;
  if (!state.conceptAttempts[id]) state.conceptAttempts[id] = { phase: 'first', token: null, hint: [], initialHints: [], result: null, draft: [] };
  renderConcept();
}
function renderConcept() {
  const quiz = state.concepts.find(item => item.id === state.conceptSelected);
  if (!quiz) return;
  const attempt = state.conceptAttempts[quiz.id];
  const done = attempt.result;
  let blankIndex = 0;
  const paragraphs = quiz.paragraphs.map(paragraph => {
    const content = paragraph.chunks.slice(0, -1).map((chunk, i) => {
      const index = blankIndex++;
      const blank = done
        ? `<span class="blank-answer">${esc(done.answers[index])}</span>`
        : `<input class="concept-input ${attempt.hint.includes(index) ? 'needs-review' : ''}" data-index="${index}" aria-label="${index + 1}번 빈칸" placeholder="답 입력" value="${esc(attempt.draft[index] || '')}" autocomplete="off" required>`;
      return esc(chunk) + blank;
    }).join('') + esc(paragraph.chunks.at(-1));
    return `<p class="concept-sentence">${content}</p>`;
  }).join('');
  const hint = attempt.initialHints.length && !done
    ? `<div class="feedback concept-feedback">${jellySvg('thinking')}<div class="speech-bubble"><strong>말랑이의 초성 힌트</strong>${attempt.initialHints.map(item => `${item.index + 1}번 빈칸: ${esc(item.initials)}`).join(' · ')}<br>이 초성과 문장 뜻을 살펴보고 다시 답해 보자.</div></div>` : '';
  const result = done
    ? `<div class="feedback concept-feedback">${growthMascot(done.correct ? 'correct' : 'encourage')}<div class="speech-bubble"><strong>${done.correct ? '개념도 잘 찾았어! 말랑이가 자랐어.' : '좋은 시도야! 답을 함께 확인해 보자.'}</strong>${esc(done.explanation)}</div></div>` : '';
  const list = state.concepts.map((item, i) => `<button type="button" class="concept-item ${item.id === quiz.id ? 'active' : ''}" data-quiz="${esc(item.id)}" aria-current="${item.id === quiz.id ? 'true' : 'false'}"><span class="concept-item-number">${String(i + 1).padStart(2, '0')}</span><strong>${esc(item.title)}</strong>${state.conceptCompleted.has(item.id) ? '<span class="done-mark" aria-label="완료">✓</span>' : ''}</button>`).join('');
  $('concept-panel').innerHTML = `<div class="concept-heading"><span class="step-label">말랑이의 빈칸 퀴즈</span><h2>개념부터 차근차근!</h2><p>음운의 기본 개념과 여덟 가지 음운 변동을 하나씩 탐구해 보세요.</p><span class="concept-progress">완료 ${state.conceptCompleted.size} / ${state.concepts.length}</span></div><div class="concept-workspace"><aside class="panel concept-list-panel"><div class="panel-heading"><span class="little-star" aria-hidden="true">✳</span><h3>탐구할 개념</h3></div><div class="concept-list">${list}</div></aside><div class="panel concept-card"><div class="concept-card-top"><span class="little-star" aria-hidden="true">✳</span><strong>${esc(quiz.title)}</strong><span class="concept-status">${done ? '완료' : '탐구 중'}</span></div><p class="concept-intro">${esc(quiz.intro)}</p>${done ? paragraphs : `<form id="concept-form">${paragraphs}<button class="primary" type="submit">${attempt.phase === 'first' ? '빈칸 확인하기' : '한 번 더 확인하기'}</button></form>`}${hint}${result}</div></div>`;
  document.querySelectorAll('.concept-item').forEach(button => button.onclick = () => selectConcept(button.dataset.quiz));
  if (!done) $('concept-form').onsubmit = submitConcept;
}
async function submitConcept(event) {
  event.preventDefault();
  const quizId = state.conceptSelected;
  const attempt = state.conceptAttempts[quizId];
  const answers = [...document.querySelectorAll('.concept-input')].map(input => input.value.trim());
  attempt.draft = answers;
  try {
    const result = await api('/concept/check', 'POST', { quizId, answers, stage: attempt.phase, attemptToken: attempt.token });
    if (!result.reveal) {
      attempt.phase = 'second'; attempt.token = result.attemptToken; attempt.hint = result.incorrectIndices; attempt.initialHints = result.initialHints;
      if (state.conceptSelected === quizId) { renderConcept(); document.querySelector(`.concept-input[data-index="${result.incorrectIndices[0]}"]`)?.focus(); }
    } else {
      attempt.result = result; state.conceptCompleted.add(quizId); if (result.correct) growMallangi(`concept:${quizId}`);
      if (state.conceptSelected === quizId) renderConcept();
      renderProblems();
    }
  } catch (e) { toast(e.message); }
}
async function loadTeacher() {
  try { state.teacher = await api('/teacher'); renderTeacher(); } catch (e) { toast(e.message); }
}
function renderTeacher() { renderEditorList(); renderStats(); showTeacherTab(state.activeTab); }
function showTeacherTab(tab) { state.activeTab = tab; document.querySelectorAll('.teacher-tab').forEach(x => x.hidden = x.id !== `${tab}-tab`); document.querySelectorAll('.teacher-tabs button').forEach(x => x.classList.toggle('active', x.dataset.tab === tab)); }
function renderEditorList() { $('editor-list').innerHTML = state.teacher.problems.map(p => `<button type="button" class="editor-item ${state.editId === p.id ? 'active' : ''}" data-id="${esc(p.id)}"><small>${esc(p.category)} · ${p.published ? '공개' : '비공개'}</small><br><strong>${esc(p.prompt)}</strong></button>`).join(''); document.querySelectorAll('.editor-item').forEach(b => b.onclick = () => editProblem(b.dataset.id)); }
function stepEditorRow(s = {}) { return `<div class="step-editor-row"><input class="edit-step-pronunciation" placeholder="중간 발음" value="${esc(s.pronunciation || '')}"><select class="edit-step-rule"><option value="">규칙 선택</option>${state.status.categories.map(c => `<option value="${esc(c)}" ${c === s.rule ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button type="button" class="remove-step" aria-label="단계 삭제">×</button></div>`; }
function bindStepRemove() { document.querySelectorAll('.remove-step').forEach(b => b.onclick = () => b.parentElement.remove()); }
function editProblem(id) {
  const p = state.teacher.problems.find(x => x.id === id); state.editId = id || null;
  $('problem-id').value = id || ''; $('edit-type').value = p?.type || 'word'; $('edit-category').value = p?.category || state.status.categories[0]; $('edit-prompt').value = p?.prompt || ''; $('edit-answer').value = p?.answer || ''; $('edit-hint').value = p?.hint || ''; $('edit-explanation').value = p?.explanation || ''; $('edit-published').checked = !!p?.published;
  $('step-rows').innerHTML = (p?.steps || []).map(stepEditorRow).join(''); $('steps-editor').hidden = $('edit-type').value !== 'process'; $('preview-box').hidden = true; bindStepRemove(); renderEditorList();
}
function editorValue() { return { type: $('edit-type').value, category: $('edit-category').value, prompt: $('edit-prompt').value, answer: $('edit-answer').value, hint: $('edit-hint').value, explanation: $('edit-explanation').value, published: $('edit-published').checked, steps: [...document.querySelectorAll('.step-editor-row')].map(row => ({ pronunciation: row.querySelector('.edit-step-pronunciation').value, rule: row.querySelector('.edit-step-rule').value })) }; }
function renderStats() { const rows = state.teacher.summary || []; $('stats-content').innerHTML = rows.length ? `<div class="stat-row"><strong>학습 주제</strong><strong>첫 답 정답률</strong><strong>풀이 건수</strong><strong>힌트 사용</strong></div>${rows.map(r => `<div class="stat-row"><strong>${esc(r.category)}</strong><div class="stat-bar"><span style="width:${r.attempts ? Math.round(r.firstCorrect / r.attempts * 100) : 0}%"></span></div><span>${r.attempts ? Math.round(r.firstCorrect / r.attempts * 100) : 0}% · ${r.attempts}건</span><span>${r.hintUsed}건</span></div>`).join('')}` : '<p class="muted">아직 완료된 풀이가 없습니다.</p>'; }
async function init() {
  $('hero-mascot').innerHTML = jellySvg('hello');
  updateMallangi();
  state.status = await api('/status'); renderCategories();
  const ownerLink = document.querySelector('#setup-form a[href^="/signin-with-chatgpt"]');
  if (ownerLink && state.status.setupAllowed) ownerLink.parentElement.textContent = '소유자 로그인이 확인되었습니다. 교사 계정을 만들어 주세요.';
  $('nav-student').onclick = () => showPage('student'); $('nav-teacher').onclick = () => showPage('teacher');
  $('mode-words').onclick = () => setStudentMode('words'); $('mode-concept').onclick = () => setStudentMode('concept');
  state.joined = await api('/problems'); renderProblems(); if (state.joined.problems[0]) selectProblem(state.joined.problems[0].id); else renderExercise();
  state.concepts = (await api('/concept')).quizzes; if (state.concepts[0]) selectConcept(state.concepts[0].id); renderProblems(); setStudentMode('concept');
  $('setup-form').onsubmit = async e => { e.preventDefault(); try { await api('/setup', 'POST', { token: $('setup-token').value, username: $('setup-name').value, password: $('setup-password').value }); state.status = await api('/status'); refreshAuth(); toast('계정을 만들었습니다. 로그인하세요.'); } catch (err) { toast(err.message); } };
  $('login-form').onsubmit = async e => { e.preventDefault(); try { await api('/login', 'POST', { username: $('login-name').value, password: $('login-password').value }); state.status = await api('/status'); refreshAuth(); } catch (err) { toast(err.message); } };
  $('logout-btn').onclick = async () => { await api('/logout', 'POST'); state.status = await api('/status'); refreshAuth(); };
  document.querySelectorAll('.teacher-tabs button').forEach(b => b.onclick = () => showTeacherTab(b.dataset.tab));
  $('new-problem').onclick = () => editProblem(null); $('edit-type').onchange = () => { $('steps-editor').hidden = $('edit-type').value !== 'process'; if ($('edit-type').value === 'process' && !$('step-rows').children.length) { $('step-rows').innerHTML = stepEditorRow(); bindStepRemove(); } };
  $('add-step').onclick = () => { $('step-rows').insertAdjacentHTML('beforeend', stepEditorRow()); bindStepRemove(); };
  $('problem-form').onsubmit = async e => { e.preventDefault(); try { const id = $('problem-id').value; const saved = await api(id ? `/problems/${id}` : '/problems', id ? 'PUT' : 'POST', editorValue()); await loadTeacher(); editProblem(saved.id); toast('문제를 저장했습니다.'); } catch (err) { toast(err.message); } };
  $('preview-btn').onclick = () => { const p = editorValue(); $('preview-box').hidden = false; $('preview-box').innerHTML = `<strong>학생 화면 미리보기</strong><h3>${esc(p.prompt || '단어를 입력하세요')}</h3><p>표준 발음을 예상해 입력합니다.</p><p><strong>힌트:</strong> ${esc(p.hint)}</p><p><strong>정답:</strong> [${esc(p.answer)}]</p><p>${esc(p.explanation)}</p>${p.steps.length ? `<ol>${p.steps.map(s => `<li>[${esc(s.pronunciation)}] · ${esc(s.rule)}</li>`).join('')}</ol>` : ''}`; };
  showPage('student');
}
init().catch(e => toast(e.message));
