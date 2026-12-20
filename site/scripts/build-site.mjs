import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const server = path.join(root, 'dist', 'server');
const config = path.join(root, 'dist', '.openai');
fs.mkdirSync(server, { recursive: true });
fs.mkdirSync(config, { recursive: true });
fs.copyFileSync(path.join(root, 'worker', 'index.js'), path.join(server, 'index.js'));
fs.copyFileSync(path.join(root, '.openai', 'hosting.json'), path.join(config, 'hosting.json'));

