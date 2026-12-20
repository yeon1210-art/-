const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const state = { page: 'student', status: null, joined: null, selected: null, phase: 'first', hint: '', result: null, attemptToken: null, cardOpen: false, cardOrder: [], cardChoices: [], teacher: null, editId: null, activeTab: 'classes', completed: new Set() };
async function api(path, method = 'GET', body) {
  const response = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청에 실패했습니다.');
  return data;
}
function toast(message) { const el = $('toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove('show'), 3500); }
function showPage(page) {
  state.page = page;
  $('student-view').hidden = page !== 'student'; $('teacher-view').hidden = page !== 'teacher';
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
  $('category-filter').innerHTML = '<option value="">전체 보기</option>' + state.status.categories.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  $('edit-category').innerHTML = state.status.categories.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
}
function renderProblems() {
  const filter = $('category-filter').value;
  const problems = state.joined.problems.filter(p => !filter || p.category === filter);
  $('progress-label').textContent = `완료 ${state.completed.size} / ${state.joined.problems.length}`;
  $('problem-list').innerHTML = problems.map((p, i) => `<button class="problem-item ${state.selected?.id === p.id ? 'active' : ''}" data-id="${esc(p.id)}"><span class="tag">${esc(p.category)} · ${p.type === 'process' ? '과정 탐구' : '발음 예상'} ${state.completed.has(p.id) ? '✓' : ''}</span><strong>${esc(p.prompt)}</strong></button>`).join('') || '<p class="muted">해당 유형의 문제가 없습니다.</p>';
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
  if (!p) { $('exercise').innerHTML = '<h2>문제를 선택하세요</h2>'; return; }
  const done = state.result;
  $('exercise').innerHTML = `<div class="topline"><span class="step-label">${p.type === 'process' ? '발음 과정 탐구' : '표준 발음 예상'}</span><span class="pill">${esc(p.category)}</span></div><h2>${esc(p.prompt)}</h2><p class="question-copy">${p.type === 'process' ? '최종 발음과 단계별 중간 발음·규칙을 적어 보세요.' : '이 단어의 표준 발음을 예상해 입력하세요.'}</p>${done ? '' : `<form id="answer-form"><div class="answer-form"><input id="answer-input" aria-label="표준 발음" placeholder="표준 발음 입력" autocomplete="off" required><button class="primary">${state.phase === 'first' ? '답 확인' : '다시 답하기'}</button></div>${p.type === 'process' ? `<div class="process-steps">${stepInputs(p.stepCount)}</div><button id="open-cards" type="button" class="secondary" style="margin-top:18px">${state.cardOpen ? '단계 카드 닫기' : '단계 카드 열기'}</button><div id="card-area"></div>` : ''}</form>`}${state.hint && !done ? `<div class="hint-box"><strong>힌트 · 살펴볼 자리</strong><br>${esc(state.hint)}</div>` : ''}${done ? `<div class="result-box"><strong>${done.correct ? '잘했어요! 정답입니다.' : '다시 살펴볼까요?'}</strong><div class="answer">[${esc(done.answer)}]</div><p>${esc(done.explanation)}</p>${done.steps?.length ? `<ol>${done.steps.map(s => `<li>[${esc(s.pronunciation)}] · ${esc(s.rule)}</li>`).join('')}</ol>` : ''}</div><button id="next-btn" class="secondary" style="margin-top:24px">다음 문제 →</button>` : ''}`;
  if (!done) {
    $('answer-form').onsubmit = submitAnswer;
    if (p.type === 'process') { $('open-cards').onclick = () => { state.cardOpen = !state.cardOpen; renderCards(); $('open-cards').textContent = state.cardOpen ? '단계 카드 닫기' : '단계 카드 열기'; }; if (state.cardOpen) renderCards(); }
  } else $('next-btn').onclick = () => { const i = state.joined.problems.findIndex(x => x.id === p.id); selectProblem(state.joined.problems[(i + 1) % state.joined.problems.length].id); };
}
function renderCards() {
  const area = $('card-area'); if (!area) return;
  if (!state.cardOpen) { area.innerHTML = ''; return; }
  if (!state.cardChoices.length) { toast('카드 구성을 불러오는 중입니다.'); loadCards(); return; }
  const remaining = state.cardChoices.filter((_, i) => !state.cardOrder.includes(i));
  area.innerHTML = `<div class="card-area"><strong>단계를 순서대로 놓아 보세요</strong><p class="muted">카드를 누르면 아래 순서에 놓입니다. 다시 누르면 돌아갑니다.</p><div class="cards">${state.cardChoices.map((c, i) => state.cardOrder.includes(i) ? '' : `<button type="button" class="card" data-card="${i}">[${esc(c.pronunciation)}] · ${esc(c.rule)}</button>`).join('')}</div><div class="card-order">${state.cardOrder.map((i, pos) => `<button type="button" class="card selected" data-undo="${i}">${pos + 1}. [${esc(state.cardChoices[i].pronunciation)}] · ${esc(state.cardChoices[i].rule)}</button>`).join('')}</div><p class="muted">카드를 모두 놓으면 답안 칸에 단계가 채워집니다.</p></div>`;
  area.querySelectorAll('[data-card]').forEach(b => b.onclick = () => { state.cardOrder.push(Number(b.dataset.card)); applyCards(); renderCards(); });
  area.querySelectorAll('[data-undo]').forEach(b => b.onclick = () => { state.cardOrder = state.cardOrder.filter(i => i !== Number(b.dataset.undo)); renderCards(); });
}
async function loadCards() {
  try { const data = await api('/cards', 'POST', { code: state.joined.code, problemId: state.selected.id }); state.cardChoices = data.cards; renderCards(); } catch (e) { toast(e.message); }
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
    const result = await api('/check', 'POST', { code: state.joined.code, problemId: p.id, stage: state.phase, answer, steps, cardUsed: state.cardOpen, attemptToken: state.attemptToken });
    if (!result.reveal) {
      state.phase = 'second'; state.hint = result.hint; state.attemptToken = result.attemptToken;
      renderExercise(); $('answer-input').value = answer;
      if (p.type === 'process') {
        document.querySelectorAll('.step-pronunciation').forEach((input, i) => { input.value = steps[i].pronunciation; });
        document.querySelectorAll('.step-rule').forEach((input, i) => { input.value = steps[i].rule; });
      }
    }
    else { state.result = result; state.completed.add(p.id); renderProblems(); renderExercise(); }
  } catch (e) { toast(e.message); }
}
async function loadTeacher() {
  try { state.teacher = await api('/teacher'); renderTeacher(); } catch (e) { toast(e.message); }
}
function renderTeacher() { renderClasses(); renderEditorList(); renderStats(); showTeacherTab(state.activeTab); }
function showTeacherTab(tab) { state.activeTab = tab; document.querySelectorAll('.teacher-tab').forEach(x => x.hidden = x.id !== `${tab}-tab`); document.querySelectorAll('.teacher-tabs button').forEach(x => x.classList.toggle('active', x.dataset.tab === tab)); }
function renderClasses() { $('class-list').innerHTML = state.teacher.classes.map(c => `<div class="class-card"><strong>${esc(c.name)}</strong><span class="class-code">${esc(c.code)}</span><span class="muted">학생에게 이 코드를 알려 주세요.</span></div>`).join('') || '<p class="muted">아직 만든 반이 없습니다.</p>'; }
function renderEditorList() { $('editor-list').innerHTML = state.teacher.problems.map(p => `<button type="button" class="editor-item ${state.editId === p.id ? 'active' : ''}" data-id="${esc(p.id)}"><small>${esc(p.category)} · ${p.published ? '공개' : '비공개'}</small><br><strong>${esc(p.prompt)}</strong></button>`).join(''); document.querySelectorAll('.editor-item').forEach(b => b.onclick = () => editProblem(b.dataset.id)); }
function stepEditorRow(s = {}) { return `<div class="step-editor-row"><input class="edit-step-pronunciation" placeholder="중간 발음" value="${esc(s.pronunciation || '')}"><select class="edit-step-rule"><option value="">규칙 선택</option>${state.status.categories.map(c => `<option value="${esc(c)}" ${c === s.rule ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><button type="button" class="remove-step" aria-label="단계 삭제">×</button></div>`; }
function bindStepRemove() { document.querySelectorAll('.remove-step').forEach(b => b.onclick = () => b.parentElement.remove()); }
function editProblem(id) {
  const p = state.teacher.problems.find(x => x.id === id); state.editId = id || null;
  $('problem-id').value = id || ''; $('edit-type').value = p?.type || 'word'; $('edit-category').value = p?.category || state.status.categories[0]; $('edit-prompt').value = p?.prompt || ''; $('edit-answer').value = p?.answer || ''; $('edit-hint').value = p?.hint || ''; $('edit-explanation').value = p?.explanation || ''; $('edit-published').checked = !!p?.published;
  $('step-rows').innerHTML = (p?.steps || []).map(stepEditorRow).join(''); $('steps-editor').hidden = $('edit-type').value !== 'process'; $('preview-box').hidden = true; bindStepRemove(); renderEditorList();
}
function editorValue() { return { type: $('edit-type').value, category: $('edit-category').value, prompt: $('edit-prompt').value, answer: $('edit-answer').value, hint: $('edit-hint').value, explanation: $('edit-explanation').value, published: $('edit-published').checked, steps: [...document.querySelectorAll('.step-editor-row')].map(row => ({ pronunciation: row.querySelector('.edit-step-pronunciation').value, rule: row.querySelector('.edit-step-rule').value })) }; }
function renderStats() { const select = $('stats-class'); const old = select.value; select.innerHTML = state.teacher.classes.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join(''); if (state.teacher.classes.some(c => c.id === old)) select.value = old; const rows = state.teacher.summary[select.value] || []; $('stats-content').innerHTML = rows.length ? `<div class="stat-row"><strong>음운 변동</strong><strong>첫 답 정답률</strong><strong>풀이 건수</strong><strong>힌트 사용</strong></div>${rows.map(r => `<div class="stat-row"><strong>${esc(r.category)}</strong><div class="stat-bar"><span style="width:${r.attempts ? Math.round(r.firstCorrect / r.attempts * 100) : 0}%"></span></div><span>${r.attempts ? Math.round(r.firstCorrect / r.attempts * 100) : 0}% · ${r.attempts}건</span><span>${r.hintUsed}건</span></div>`).join('')}` : '<p class="muted">반을 만들면 결과가 표시됩니다.</p>'; }
async function init() {
  state.status = await api('/status'); renderCategories();
  $('nav-student').onclick = () => showPage('student'); $('nav-teacher').onclick = () => showPage('teacher');
  $('join-form').onsubmit = async e => { e.preventDefault(); try { state.joined = await api('/join', 'POST', { code: $('class-code').value }); state.completed.clear(); $('join-panel').hidden = true; $('work-panel').hidden = false; $('class-heading').textContent = state.joined.name + '의 음운 탐구'; renderProblems(); if (state.joined.problems[0]) selectProblem(state.joined.problems[0].id); else renderExercise(); } catch (err) { toast(err.message); } };
  $('leave-btn').onclick = () => { state.joined = null; $('join-panel').hidden = false; $('work-panel').hidden = true; };
  $('category-filter').onchange = renderProblems;
  $('setup-form').onsubmit = async e => { e.preventDefault(); try { await api('/setup', 'POST', { token: $('setup-token').value, username: $('setup-name').value, password: $('setup-password').value }); state.status = await api('/status'); refreshAuth(); toast('계정을 만들었습니다. 로그인하세요.'); } catch (err) { toast(err.message); } };
  $('login-form').onsubmit = async e => { e.preventDefault(); try { await api('/login', 'POST', { username: $('login-name').value, password: $('login-password').value }); state.status = await api('/status'); refreshAuth(); } catch (err) { toast(err.message); } };
  $('logout-btn').onclick = async () => { await api('/logout', 'POST'); state.status = await api('/status'); refreshAuth(); };
  document.querySelectorAll('.teacher-tabs button').forEach(b => b.onclick = () => showTeacherTab(b.dataset.tab));
  $('class-form').onsubmit = async e => { e.preventDefault(); try { await api('/classes', 'POST', { name: $('class-name').value }); $('class-name').value = ''; await loadTeacher(); toast('반을 만들었습니다.'); } catch (err) { toast(err.message); } };
  $('new-problem').onclick = () => editProblem(null); $('edit-type').onchange = () => { $('steps-editor').hidden = $('edit-type').value !== 'process'; if ($('edit-type').value === 'process' && !$('step-rows').children.length) { $('step-rows').innerHTML = stepEditorRow(); bindStepRemove(); } };
  $('add-step').onclick = () => { $('step-rows').insertAdjacentHTML('beforeend', stepEditorRow()); bindStepRemove(); };
  $('problem-form').onsubmit = async e => { e.preventDefault(); try { const id = $('problem-id').value; const saved = await api(id ? `/problems/${id}` : '/problems', id ? 'PUT' : 'POST', editorValue()); await loadTeacher(); editProblem(saved.id); toast('문제를 저장했습니다.'); } catch (err) { toast(err.message); } };
  $('preview-btn').onclick = () => { const p = editorValue(); $('preview-box').hidden = false; $('preview-box').innerHTML = `<strong>학생 화면 미리보기</strong><h3>${esc(p.prompt || '단어를 입력하세요')}</h3><p>표준 발음을 예상해 입력합니다.</p><p><strong>힌트:</strong> ${esc(p.hint)}</p><p><strong>정답:</strong> [${esc(p.answer)}]</p><p>${esc(p.explanation)}</p>${p.steps.length ? `<ol>${p.steps.map(s => `<li>[${esc(s.pronunciation)}] · ${esc(s.rule)}</li>`).join('')}</ol>` : ''}`; };
  $('stats-class').onchange = renderStats;
  showPage('student');
}
init().catch(e => toast(e.message));

