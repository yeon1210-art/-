import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const appRoot = path.resolve(root, '..');
const seed = require(path.join(appRoot, 'server.js')).freshData();
const concept = JSON.parse(fs.readFileSync(path.join(appRoot, 'concept-quiz.json'), 'utf8'));
const replacements = JSON.parse(fs.readFileSync(path.join(appRoot, 'pronunciation-replacements.json'), 'utf8'));
let html = fs.readFileSync(path.join(appRoot, 'public/index.html'), 'utf8');
let js = fs.readFileSync(path.join(appRoot, 'public/app.js'), 'utf8');
const css = fs.readFileSync(path.join(appRoot, 'public/style.css'), 'utf8');
html = html.replace(/<label>설정 코드<input id="setup-token" required><\/label>/, '<p class="muted">사이트 소유자 계정으로 로그인한 뒤 교사 계정을 만드세요. <a href="/signin-with-chatgpt?returnTo=%2F">소유자 로그인</a></p>');
html = html.replace('서버를 처음 실행했을 때 터미널에 표시된 설정 코드를 입력하세요.', '사이트 소유자만 첫 교사 계정을 만들 수 있습니다.');
js = js.replace("token: $('setup-token').value, ", '');
const source = fs.readFileSync(path.join(root, 'worker/main.js'), 'utf8');
fs.writeFileSync(path.join(root, 'worker/index.js'), source.replace('__ASSETS__', JSON.stringify({ html, js, css })).replace('__SEED__', JSON.stringify(seed)).replace('__CONCEPT__', JSON.stringify(concept)).replace('__REPLACEMENTS__', JSON.stringify(replacements)));

