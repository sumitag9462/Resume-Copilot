const { spawn } = require('node:child_process');
const path = require('node:path');
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}
for (const [dir, args] of [
  ['ai-resume-backend', ['server.js']],
  ['ai-resume-frontend', ['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','3000','--strictPort']]
]) {
  const child = spawn(process.execPath,args,{ cwd:path.resolve(__dirname,'..',dir),stdio:'inherit' });
  children.push(child);
  child.once('exit', code => stop(code ?? 1));
  child.once('error', () => stop(1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
