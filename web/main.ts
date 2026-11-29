import { apps, Desktop, get, paintDesktop, type App } from './desktop.js';
import { Engine, type Bank, type Snapshot, type Response } from './engine.js';
import { monitor, nerd, type Pane, type Timing } from './diagnostics.js';
import { quiz, resultCard } from './question.js';
import { Terminal } from './terminal.js';
import { fixed } from './plots.js';

const desktop = new Desktop();
paintDesktop();

const question = desktop.body('quiz');
const inspector = desktop.body('nerd');
const monitorBody = desktop.body('monitor');
const readme = desktop.body('readme');
const manual = desktop.body('manual');
const engine = new Engine();
let bank: Bank;
let state: Snapshot | undefined;
let cardUrl: string | undefined;
let busy = false;
let pane: Pane = 'Posterior';
let inspected: number | undefined;
let inspectRequest = 0;
let timing: Timing = { last: 0, total: 0, calls: 0, memory: 0 };

const docs = {
  readme: 'README.md', model: 'model.md', manual: 'manual.txt', license: 'LICENSE',
} as const;
type Doc = keyof typeof docs;

const files = new Map<Doc, Promise<string>>();

function loadDoc(name: Doc) {
  const cached = files.get(name);
  if (cached) return cached;
  const request = fetch(`./docs/${docs[name]}`).then(res => {
    if (!res.ok) throw new Error(`Could not load ${docs[name]} (HTTP ${res.status}).`);
    return res.text();
  }).catch(e => {
    files.delete(name);
    throw e;
  });
  files.set(name, request);
  return request;
}

async function openDoc(name: Doc) {
  const home = name === 'manual' ? 'manual' : 'readme';
  const view = home === 'manual' ? manual : readme;
  desktop.setTitle(home, name === 'manual' ? apps.manual.title : docs[name]);
  view.innerHTML = `<article class="doc"><nav class="doc-nav" aria-label="Documentation">
    ${home === 'readme' ? '<button type="button" class="text-action" data-doc="summary">Overview</button>' : ''}
    ${Object.keys(docs).filter(key => key !== name).map(key =>
      `<button type="button" class="text-action secondary" data-doc="${key}">${key === 'manual' ? apps.manual.title : docs[key as Doc]}</button>`).join('')}
    </nav><pre role="region" aria-label="Document contents">Loading…</pre></article>`;
  const pre = get(view, 'pre');
  desktop.open(home);
  try {
    const text = await loadDoc(name);
    if (pre.isConnected) pre.textContent = text;
  } catch (e) {
    if (pre.isConnected) pre.textContent = (e as Error).message;
  }
}

function showReadme() {
  desktop.setTitle('readme', apps.readme.title);
  readme.innerHTML = `<article class="readme">
    <h2>About this thing</h2>
    <ul class="readme-list">
      <li>A small open-source questionnaire about attraction.</li>
      <li>A Bayesian model picks what to ask next.</li>
      <li>Answers stay in this tab. The score is for entertainment.</li>
    </ul>
    <div class="readme-actions">
      <button class="text-action" type="button" data-doc="manual">Read the manual →</button>
      <button class="text-action secondary" type="button" data-doc="readme">Full README</button>
    </div>
  </article>`;
}

const starter = '<p class="boot" role="status">Starting the local engine…</p>';
question.innerHTML = starter;
inspector.innerHTML = starter;
monitorBody.innerHTML = starter;
manual.innerHTML = '<p class="boot"><button class="text-action" type="button" data-doc="manual">Read man gaydar</button></p>';
showReadme();

const commands: Record<string, App> = { gaydar: 'quiz', nerdmode: 'nerd', terminal: 'terminal',
  'README.md': 'readme', readme: 'readme', manual: 'manual', monitor: 'monitor', 'system-monitor': 'monitor' };

const terminal = new Terminal(desktop.body('terminal'), async line => {
  const [cmd, ...args] = line.split(/\s+/);
  const target = args.join(' ');
  switch (cmd) {
    case 'help':
      return 'open <app>       launch an application\n' +
        'ls, pwd          see what is here\n' +
        'stats            inspect the current model\n' +
        'cat <file>       read README.md or model.md\n' +
        'man gaydar       read the manual\n' +
        'reset, clear     restart the quiz or clear the terminal';
    case 'pwd': return '~/gaydar';
    case 'ls': return 'gaydar  nerdmode  terminal  system-monitor  README.md  model.md  LICENSE';
    case 'man':
      if (target !== 'gaydar') return 'usage: man gaydar';
      await openDoc('manual');
      return;
    case 'cat': {
      const names = Object.keys(docs) as Doc[];
      const doc = names.find(key => docs[key] === target && key !== 'manual');
      if (!doc) return 'usage: cat README.md | model.md | LICENSE';
      await openDoc(doc);
      return;
    }
    case 'stats':
      return state ? `${state.answered} model answers, ${state.history.length} prompts\n${fixed(state.entropy, 3)} bits, ${Math.round(state.ess)}/${state.points} effective points\nLast call: ${fixed(timing.last)} ms` :
        'The model is still starting.';
    case 'reset':
      if (!state || busy) return 'The engine is busy.';
      await restart();
      return 'Questionnaire restarted.';
    case 'open': {
      const app = Object.hasOwn(commands, target) ? commands[target] : undefined;
      if (!app) return 'usage: open gaydar | nerdmode | terminal | readme | manual | monitor';
      if (app === 'manual') await openDoc('manual');
      else desktop.open(app);
      return;
    }
    case 'gaydar': case './gaydar':
      if (args.length && target !== '--local') return 'usage: gaydar [--local]';
      desktop.open('quiz');
      return;
    case 'nerdmode': case './nerdmode':
      desktop.open('nerd');
      return;
    default: return 'Unknown command. Try help.';
  }
});

desktop.open('readme', false);
desktop.open('terminal', false);
desktop.open('quiz', false);

for (const name of Object.keys(docs) as Doc[]) void loadDoc(name).catch(() => {});

function report(message: string) {
  question.querySelector('.session-notice')?.remove();
  const p = document.createElement('p');
  p.className = 'session-notice';
  p.setAttribute('role', 'status');
  p.textContent = message;
  question.prepend(p);
}

function seed() { return crypto.getRandomValues(new Uint32Array(1))[0]; }

async function useSession(task: () => Promise<Response<Snapshot>>, focus: boolean, reset = false) {
  if (busy) return;
  busy = true;
  question.setAttribute('aria-busy', 'true');
  try {
    const r = await task();
    if (reset) {
      pane = 'Posterior';
      inspected = undefined;
      timing = { last: 0, total: 0, calls: 0, memory: 0 };
    }
    state = r.data;
    timing.last = r.ms;
    timing.total += r.ms;
    timing.calls++;
    timing.memory = r.memory;
    renderQuiz(state, focus);
    if (desktop.shown('monitor')) monitorBody.innerHTML = monitor(state, timing);
    inspectRequest++;
    if (desktop.shown('nerd')) void updateInspector();
  } finally {
    busy = false;
    question.removeAttribute('aria-busy');
  }
}

function renderQuiz(s: Snapshot, focus: boolean) {
  if (cardUrl) {
    URL.revokeObjectURL(cardUrl);
    cardUrl = undefined;
  }
  desktop.setTitle('quiz', s.stop ? 'gaydar · Results' : apps.quiz.title);
  (question.closest('.window') as HTMLElement).dataset.results = String(!!s.stop);
  question.innerHTML = quiz(bank, s);
  question.scrollTop = 0;
  if (focus && desktop.focused('quiz')) question.querySelector<HTMLElement>('[tabindex="-1"]')?.focus();
}

desktop.onOpen = id => {
  if (!state) return;
  if (id === 'nerd') void updateInspector();
  if (id === 'monitor') monitorBody.innerHTML = monitor(state, timing);
};

async function updateInspector(restore?: string) {
  if (!state) return;
  const s = state;
  const request = ++inspectRequest;
  const id = inspected ?? (s.likelihood && s.question !== null
    ? s.question : s.candidates[0]?.question ?? s.history[0]?.question ?? 0);
  const scroll = restore ? 0 : inspector.scrollTop;
  const apply = (body: string, focus?: string) => {
    inspector.innerHTML = body;
    inspector.scrollTop = scroll;
    if (desktop.focused('nerd') && focus) inspector.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };
  if (pane !== 'Likelihood' || (s.likelihood && id === s.question)) {
    apply(nerd(bank, s, pane, id, s.likelihood), restore);
    return;
  }
  apply(nerd(bank, s, pane, id, null), restore);
  try {
    const result = await engine.call('likelihood', id);
    if (request !== inspectRequest) return;
    let focus: string | undefined;
    if (inspector.contains(document.activeElement)) {
      focus = document.activeElement?.matches('select') ? '#likelihood' : restore;
    }
    apply(nerd(bank, s, pane, id, result.data), focus);
  } catch (e) {
    const status = inspector.querySelector('#likelihood-status');
    if (request === inspectRequest && status) status.textContent = (e as Error).message;
  }
}

async function toggleCard() {
  const panel = get(question, '#result-card');
  const button = get<HTMLButtonElement>(question, '[data-quiz="card"]');
  if (panel.hidden && !cardUrl) {
    button.disabled = true;
    const blob = await resultCard(state!);
    if (!panel.isConnected) return;
    button.disabled = false;
    if (!blob) { report('Could not create the result card.'); return; }
    cardUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = cardUrl;
    link.download = 'gaydar-result.png';
    link.textContent = 'Save PNG ↓';
    link.className = 'button primary';
    const preview = document.createElement('img');
    preview.src = cardUrl;
    preview.alt = 'Result card with the radar index and its model interval';
    preview.width = 900;
    preview.height = 530;
    panel.append(link, preview);
  }
  panel.hidden = !panel.hidden;
  button.textContent = panel.hidden ? 'Show result card' : 'Hide result card';
  button.setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden) panel.querySelector('a')?.focus();
}

async function restart() {
  await useSession(() => engine.call('reset', seed(), 4096), true, true);
}

async function answer(reply: number) {
  const id = state?.question;
  if (id == null || busy) return;
  try {
    await useSession(() => engine.call('answer', id, reply), true);
  } catch (e) { report((e as Error).message); }
}

document.addEventListener('click', e => {
  if (!(e.target instanceof Element)) return;
  const doc = e.target.closest<HTMLElement>('[data-doc]')?.dataset.doc;
  if (doc === 'summary') {
    showReadme();
    desktop.open('readme');
  } else if (doc && Object.hasOwn(docs, doc)) void openDoc(doc as Doc);
  else if (e.target.closest('[data-app="manual"]') && !manual.querySelector('pre')) void openDoc('manual');
});

question.addEventListener('click', async e => {
  if (!(e.target instanceof Element)) return;
  const pick = e.target.closest<HTMLElement>('[data-answer]')?.dataset.answer;
  if (pick !== undefined) { await answer(Number(pick)); return; }
  if (!state || busy) return;
  const action = e.target.closest<HTMLElement>('[data-quiz]')?.dataset.quiz;
  try {
    switch (action) {
      case 'finish': await useSession(() => engine.call('finish'), true); break;
      case 'reset': await restart(); break;
      case 'card': await toggleCard(); break;
    }
  } catch (err) { report((err as Error).message); }
});
question.addEventListener('keydown', e => {
  if (!desktop.focused('quiz') || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || !/^[1-5]$/.test(e.key)) return;
  const pick = state?.order[Number(e.key) - 1];
  if (pick === undefined) return;
  e.preventDefault();
  void answer(pick);
});

inspector.addEventListener('click', e => {
  if (!(e.target instanceof Element)) return;
  const button = e.target.closest<HTMLElement>('[data-pane], [data-inspect]');
  if (!button) return;
  if (button.dataset.pane) {
    pane = button.dataset.pane as Pane;
    void updateInspector(`[data-pane="${pane}"]`);
  } else {
    inspected = Number(button.dataset.inspect);
    pane = 'Likelihood';
    void updateInspector('#likelihood');
  }
});
inspector.addEventListener('change', e => {
  if (e.target instanceof HTMLSelectElement && e.target.matches('[data-likelihood]')) {
    inspected = Number(e.target.value);
    void updateInspector('#likelihood');
  }
});

async function boot() {
  try {
    bank = (await engine.call('item_bank')).data;
    await useSession(() => engine.call('reset', seed(), 4096), false, true);
    terminal.write('gaydar ready.');
  } catch (e) {
    for (const body of [question, inspector, monitorBody]) {
      const status = document.createElement('p');
      status.className = 'boot';
      status.setAttribute('role', 'alert');
      status.textContent = (e as Error).message;
      const retry = document.createElement('button');
      retry.className = 'button';
      retry.textContent = 'Reload desktop';
      retry.addEventListener('click', () => location.reload());
      body.replaceChildren(status, retry);
    }
    terminal.write((e as Error).message);
  }
}
void boot();
