export const apps = {
  quiz: { title: 'gaydar · Questionnaire', short: 'gaydar', icon: 'gaydar' },
  nerd: { title: 'nerdmode', short: 'nerdmode', icon: 'nerd' },
  terminal: { title: 'terminal · ~/gaydar', short: 'terminal', icon: 'terminal' },
  readme: { title: 'README.md', short: 'README.md', icon: 'readme' },
  manual: { title: 'man gaydar', short: 'man gaydar', icon: 'manual' },
  monitor: { title: 'System monitor', short: 'System monitor', icon: 'monitor' },
} as const;

export type App = keyof typeof apps;

export function icon(name: string) {
  return `<i class="icon icon-${name}" aria-hidden="true"></i>`;
}

type Rect = { x: number; y: number; w: number; h: number };
type Win = { id: App; el: HTMLElement; body: HTMLElement; title: HTMLElement; task: HTMLButtonElement;
  bar: HTMLElement; maxButton: HTMLButtonElement; rect: Rect; state: 'shown' | 'min' | 'closed';
  max: boolean; moved: boolean; z: number };

export function get<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string) {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`missing element ${selector}`);
  return el;
}

export class Desktop {
  private stage = get(document, '.desktop');
  private layer = get(document, '.windows');
  private tasks = get(document, '.tasks');
  private shortcuts = get(document, '.shortcuts');
  private launcher = get(document, '.launcher');
  private switcher = get<HTMLButtonElement>(document, '#apps');
  private wins = new Map<App, Win>();
  private top = 0;
  private active?: App;
  onOpen?: (id: App) => void;

  constructor() {
    for (const id of Object.keys(apps) as App[]) {
      const app = apps[id];
      const el = document.createElement('section');
      el.className = `window window-${id}`;
      el.setAttribute('aria-labelledby', `title-${id}`);
      el.hidden = true;
      el.innerHTML = `<header class="titlebar" tabindex="0">
        ${icon(app.icon)}<span class="title" id="title-${id}">${app.title}</span>
        <div class="window-actions">
          <button type="button" data-window="min" title="Minimize" aria-label="Minimize ${app.short}"><span></span></button>
          <button type="button" data-window="max" title="Maximize" aria-label="Maximize ${app.short}"><span></span></button>
          <button type="button" data-window="close" title="Close" aria-label="Close ${app.short}"><span></span></button>
        </div>
      </header><div class="window-body"></div><span class="resize" aria-hidden="true"></span>`;
      const task = document.createElement('button');
      task.type = 'button';
      task.className = 'task';
      task.hidden = true;
      task.innerHTML = `${icon(app.icon)} <span class="task-title">${app.title}</span>`;
      task.setAttribute('aria-label', `Switch to ${app.short}`);
      this.layer.append(el);
      this.tasks.append(task);
      const win: Win = { id, el, task, body: get(el, '.window-body'), bar: get(el, '.titlebar'),
        title: get(el, '.title'), maxButton: get(el, '[data-window="max"]'),
        rect: this.initial(id), state: 'closed', max: false, moved: false, z: 0 };
      this.wins.set(id, win);

      const open = (className: string) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = className;
        b.dataset.app = id;
        b.innerHTML = `${icon(app.icon)} <span>${app.short}</span>`;
        return b;
      };
      this.launcher.append(open('launch'));
      if (id !== 'manual' && id !== 'monitor') this.shortcuts.append(open('shortcut'));

      task.addEventListener('click', () => {
        if (this.active === id && win.state === 'shown') this.hide(id, 'min', false);
        else this.open(id, false);
      });
      el.addEventListener('pointerdown', () => this.activate(win));
      el.addEventListener('focusin', () => this.activate(win));
      win.bar.addEventListener('pointerdown', e => {
        if (!(e.target as Element).closest('button')) this.drag(e, win, false);
      });
      win.bar.addEventListener('dblclick', e => {
        if (!(e.target as Element).closest('button')) this.maximize(win);
      });
      win.bar.addEventListener('keydown', e => this.moveKey(e, win));
      get(el, '.resize').addEventListener('pointerdown', e => this.drag(e, win, true));
      get(el, '[data-window="min"]').addEventListener('click', () => this.hide(id, 'min', true));
      get(el, '[data-window="close"]').addEventListener('click', () => this.hide(id, 'closed', true));
      win.maxButton.addEventListener('click', () => this.maximize(win));
      this.place(win);
    }
    this.tasks.insertBefore(this.wins.get('readme')!.task, this.wins.get('terminal')!.task);
    this.switcher.addEventListener('click', () => this.menu(this.launcher.hidden));
    document.addEventListener('click', e => {
      if (!(e.target instanceof Element)) return;
      const app = e.target.closest<HTMLElement>('[data-app]')?.dataset.app;
      if (app && Object.hasOwn(apps, app)) this.open(app as App);
      if (!e.target.closest('#apps, .launcher')) this.menu(false);
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !this.launcher.hidden) {
        this.menu(false);
        this.switcher.focus();
      }
    });
    new ResizeObserver(() => {
      for (const win of this.wins.values()) {
        if (!win.moved) win.rect = this.initial(win.id);
        this.place(win);
      }
    }).observe(this.stage);
  }

  body(id: App) { return this.wins.get(id)!.body; }

  focused(id: App) { return this.active === id; }

  shown(id: App) { return this.wins.get(id)!.state === 'shown'; }

  setTitle(id: App, title: string) {
    const win = this.wins.get(id)!;
    win.title.textContent = title;
    get(win.task, '.task-title').textContent = title;
  }

  open(id: App, focus = true) {
    const win = this.wins.get(id)!;
    win.state = 'shown';
    win.el.hidden = false;
    win.task.hidden = false;
    this.menu(false);
    this.activate(win);
    if (focus) win.bar.focus({ preventScroll: true });
    this.onOpen?.(id);
  }

  private menu(open: boolean) {
    this.launcher.hidden = !open;
    this.switcher.setAttribute('aria-expanded', String(open));
    if (open) get(this.launcher, 'button').focus();
  }

  private activate(win: Win) {
    if (win.state !== 'shown' || this.active === win.id) return;
    this.active = win.id;
    win.z = ++this.top;
    win.el.style.zIndex = String(win.z);
    this.syncActive();
  }

  private syncActive() {
    for (const win of this.wins.values()) {
      const active = this.active === win.id;
      win.el.dataset.active = String(active);
      win.task.setAttribute('aria-pressed', String(active));
      win.task.dataset.minimized = String(win.state === 'min');
    }
  }

  private hide(id: App, how: 'min' | 'closed', focus: boolean) {
    const win = this.wins.get(id)!;
    win.state = how;
    win.el.hidden = true;
    win.task.hidden = how === 'closed';
    if (this.active === id) {
      this.active = undefined;
      const next = Array.from(this.wins.values()).filter(w => w.state === 'shown').sort((a, b) => b.z - a.z)[0];
      if (next) this.activate(next);
    }
    this.syncActive();
    if (focus) {
      const target = how === 'min' ? win.task : this.shortcuts.querySelector<HTMLElement>(`[data-app="${id}"]`) ?? this.switcher;
      target.focus({ preventScroll: true });
    }
  }

  private initial(id: App): Rect {
    const w = this.stage.clientWidth;
    const h = this.stage.clientHeight;
    const side = Math.round(w * .685);
    const sideWidth = Math.round(w * .299);
    switch (id) {
      case 'quiz': return { x: Math.round(w * .121), y: Math.round(h * .073), w: Math.round(w * .538), h: Math.round(h * (h < 750 ? .904 : .881)) };
      case 'readme': return { x: side, y: Math.round(h * (h < 750 ? .217 : .231)), w: sideWidth, h: Math.round(h * (h < 750 ? .375 : .350)) };
      case 'terminal': return { x: side, y: Math.round(h * .613), w: sideWidth, h: Math.round(h * .221) };
      case 'nerd': return { x: Math.round(w * .285), y: Math.round(h * .095), w: Math.round(w * .57), h: Math.round(h * .81) };
      case 'manual': return { x: Math.round(w * .31), y: Math.round(h * .105), w: Math.round(w * .48), h: Math.round(h * .72) };
      case 'monitor': return { x: Math.round(w * .43), y: Math.round(h * .23), w: Math.round(w * .40), h: Math.round(h * .53) };
    }
  }

  private place(win: Win) {
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    const { x, y, w, h } = win.rect;
    const width = Math.min(W - 22, Math.max(w, win.id === 'quiz' ? 400 : 290));
    const height = Math.min(H - 22, Math.max(h, 145));
    const r = win.max ? { x: 11, y: 11, w: W - 22, h: H - 22 } : {
      x: Math.max(0, Math.min(x, W - width - 10)), y: Math.max(0, Math.min(y, H - height - 10)),
      w: width, h: height,
    };
    win.el.style.left = `${r.x}px`;
    win.el.style.top = `${r.y}px`;
    win.el.style.width = `${r.w}px`;
    win.el.style.height = `${r.h}px`;
    win.el.dataset.max = String(win.max);
  }

  private maximize(win: Win) {
    win.max = !win.max;
    this.place(win);
    const label = win.max ? 'Restore' : 'Maximize';
    win.maxButton.title = label;
    win.maxButton.setAttribute('aria-label', `${label} ${apps[win.id].short}`);
  }

  private moveKey(e: KeyboardEvent, win: Win) {
    if (!e.altKey || win.max || e.target !== win.bar || matchMedia('(max-width: 850px)').matches) return;
    const steps: Record<string, [number, number]> = { ArrowUp: [0, -16], ArrowDown: [0, 16],
      ArrowLeft: [-16, 0], ArrowRight: [16, 0] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    win.rect = this.visibleRect(win);
    this.nudge(win, win.rect, step[0], step[1], e.shiftKey);
  }

  private visibleRect(win: Win): Rect {
    return { x: win.el.offsetLeft, y: win.el.offsetTop, w: win.el.offsetWidth, h: win.el.offsetHeight };
  }

  private nudge(win: Win, start: Rect, dx: number, dy: number, resize: boolean) {
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    win.moved = true;
    win.rect = resize ? { ...start,
      w: Math.max(win.id === 'quiz' ? 400 : 290, Math.min(start.w + dx, W - start.x - 10)),
      h: Math.max(145, Math.min(start.h + dy, H - start.y - 10)) } : {
      ...start, x: Math.max(0, Math.min(start.x + dx, W - start.w - 10)),
      y: Math.max(0, Math.min(start.y + dy, H - start.h - 10)),
    };
    this.place(win);
  }

  private drag(e: PointerEvent, win: Win, resize: boolean) {
    if (e.button !== 0 || win.max || matchMedia('(max-width: 850px)').matches) return;
    const start = this.visibleRect(win);
    const { clientX: x, clientY: y, pointerId } = e;
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(pointerId);
    const move = (p: PointerEvent) => {
      if (p.pointerId === pointerId) this.nudge(win, start, p.clientX - x, p.clientY - y, resize);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', end);
  }
}

export function paintDesktop() {
  const canvas = get<HTMLCanvasElement>(document, '.wallpaper');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = '#172321';
  for (const r of [13, 30, 48, 64]) {
    const n = Math.round(2 * Math.PI * r / 4);
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n;
      ctx.fillRect(Math.round(66 + r * Math.cos(a)), Math.round(66 + r * Math.sin(a)), 2, 1);
    }
  }
  ctx.fillRect(65, 65, 3, 3);
  const clock = get<HTMLTimeElement>(document, '.clock');
  const formatter = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const tick = () => {
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = formatter.format(now);
  };
  tick();
  setInterval(tick, 5_000);
}
