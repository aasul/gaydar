import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

async function moduleApi() {
  const bytes = await readFile(new URL('../dist/gaydar.wasm', import.meta.url));
  const { module, instance } = await WebAssembly.instantiate(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const api = instance.exports;
  const decode = new TextDecoder();
  return (name, ...args) => {
    const length = api[name](...args);
    return JSON.parse(decode.decode(new Uint8Array(api.memory.buffer, api.output_ptr(), length)));
  };
}

test('the browser module runs a seeded session and can discard it', async () => {
  const call = await moduleApi();
  const b = call('item_bank');
  assert.equal(b.dimensions.length, 8);
  assert.ok(b.questions.length > 30);
  const start = call('reset', 71, 4096);
  assert.equal(b.questions[start.question].id, 'crush-space');
  assert.equal(start.history.length, 0);
  assert.equal(start.stop, null);
  assert.ok(call('answer', 999, 0).error);
  assert.ok(call('finish').error);

  let s = call('answer', start.question, -1);
  assert.equal(s.answered, 0);
  assert.deepEqual(s.dimensions, start.dimensions);
  s = call('answer', s.question, -2);
  assert.deepEqual(s.dimensions, start.dimensions);
  while (s.question !== null) {
    const { question, order } = s;
    assert.equal(order.length, b.questions[question].options.length);
    assert.equal(new Set(order).size, order.length);
    if (b.questions[question].kind !== 'aside') {
      const l = call('likelihood', question);
      assert.deepEqual(l.labels, b.questions[question].options);
      assert.equal(l.x.length, 61);
    }
    s = call('answer', question, order[question % order.length]);
  }
  assert.ok(s.stop);
  assert.ok(s.answered >= 4 && s.history.length <= s.limit);
  assert.ok(s.index.low < s.index.mean && s.index.mean < s.index.high);
  assert.deepEqual(call('reset', 71, 4096), start);
});

test('the browser module supports early finish after four informative answers', async () => {
  const call = await moduleApi();
  let s = call('reset', 28, 4096);
  for (let i = 0; i < 4; i++) s = call('answer', s.question, s.order[2]);
  assert.equal(s.answered, 4);
  s = call('finish');
  assert.equal(s.stop, 'manual');
  assert.equal(s.question, null);
  assert.ok(s.index);
});

test('invalid answers and premature finish leave the session unchanged', async () => {
  const call = await moduleApi();
  const start = call('reset', 91, 256);
  assert.ok(call('answer', start.question, -3).error);
  assert.ok(call('answer', start.question, 99).error);
  assert.ok(call('finish').error);
  const after = call('answer', start.question, 0);
  call('reset', 91, 256);
  assert.deepEqual(after, call('answer', start.question, 0));
});

test('the sixth prompt is an unscored biscuit break', async () => {
  const call = await moduleApi();
  const bank = call('item_bank');
  let s = call('reset', 17, 256);
  for (let i = 0; i < 5; i++) s = call('answer', s.question, -1);
  assert.equal(bank.questions[s.question].id, 'intermission');
  const next = call('answer', s.question, s.order[0]);
  assert.equal(next.answered, s.answered);
  assert.deepEqual(next.dimensions, s.dimensions);
  assert.equal(next.ess, s.ess);
  assert.equal(next.history.at(-1).predictive, null);
});
