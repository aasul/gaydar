import { get } from './desktop.js';

export type RunCommand = (line: string) => Promise<string | undefined>;

export class Terminal {
  private log: HTMLElement;
  private input: HTMLInputElement;
  private lines: string[] = [];
  private cursor = 0;
  private running = false;

  constructor(private view: HTMLElement, run: RunCommand) {
    view.innerHTML = `<div class="terminal"><pre class="terminal-log" role="log" aria-label="Command output"></pre>
      <form class="terminal-form"><label for="command">~/gaydar$</label>
      <input id="command" name="command" type="text" placeholder="▉" maxlength="240"
        autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="Terminal command"></form></div>`;
    this.log = get(view, '.terminal-log');
    this.input = get(view, 'input');
    this.write('~/gaydar$ ./gaydar --local\nStarting gaydar (local inference)…');
    get(view, 'form').addEventListener('submit', async e => {
      e.preventDefault();
      const line = this.input.value.trim();
      if (!line || this.running) return;
      this.running = true;
      this.lines.push(line);
      if (this.lines.length > 50) this.lines.shift();
      this.cursor = this.lines.length;
      this.input.value = '';
      this.write(`~/gaydar$ ${line}`);
      try {
        if (line === 'clear') this.log.textContent = '';
        else {
          const output = await run(line);
          if (output) this.write(output);
        }
      } catch (e) {
        this.write(e instanceof Error ? e.message : String(e));
      } finally {
        this.running = false;
      }
    });
    this.input.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      if (e.key === 'ArrowUp' && this.cursor > 0) this.cursor--;
      if (e.key === 'ArrowDown' && this.cursor < this.lines.length) this.cursor++;
      this.input.value = this.lines[this.cursor] ?? '';
    });
  }

  write(text: string) {
    this.log.textContent = (this.log.textContent + text + '\n').split('\n').slice(-180).join('\n');
    requestAnimationFrame(() => { this.view.scrollTop = this.view.scrollHeight; });
  }
}
