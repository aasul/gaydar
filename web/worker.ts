import type { Request, WorkerResponse } from './engine.js';

type Wasm = WebAssembly.Exports & { memory: WebAssembly.Memory; output_ptr: () => number } &
  Record<Request['op'], (...args: number[]) => number>;

async function load() {
  const res = await fetch(new URL('./gaydar.wasm', import.meta.url));
  if (!res.ok) throw new Error(`Could not load gaydar.wasm (HTTP ${res.status}).`);
  const { instance } = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  return instance.exports as Wasm;
}

const wasm = load();
const decoder = new TextDecoder();

globalThis.addEventListener('message', async ({ data: { id, op, args } }: MessageEvent<Request>) => {
  let reply: WorkerResponse;
  try {
    const api = await wasm;
    const start = performance.now();
    const len = api[op](...args);
    const bytes = new Uint8Array(api.memory.buffer, api.output_ptr(), len);
    const data = JSON.parse(decoder.decode(bytes));
    if (data?.error) throw new Error(data.error);
    reply = { id, data, ms: performance.now() - start, memory: api.memory.buffer.byteLength };
  } catch (e) {
    reply = { id, error: e instanceof Error ? e.message : String(e) };
  }
  globalThis.postMessage(reply);
});
