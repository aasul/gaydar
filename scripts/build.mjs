import { spawnSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';

function run(bin, args) {
  const { status, error } = spawnSync(bin, args, { stdio: 'inherit' });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

run('cargo', ['build', '--release', '--lib', '--target', 'wasm32-unknown-unknown', '--locked']);
run(process.execPath, ['node_modules/typescript/bin/tsc']);
await mkdir('dist', { recursive: true });
for (const name of ['index.html', 'style.css', 'icons.png', 'favicon.png', 'wordmark.png', 'terminal.woff', 'font-license.txt']) {
  await copyFile('web/' + name, 'dist/' + name);
}
await mkdir('dist/docs', { recursive: true });
for (const name of ['README.md', 'LICENSE', 'docs/model.md', 'docs/manual.txt', 'docs/gaydar.1']) {
  await copyFile(name, 'dist/docs/' + name.split('/').at(-1));
}
await copyFile('target/wasm32-unknown-unknown/release/gaydar.wasm', 'dist/gaydar.wasm');
