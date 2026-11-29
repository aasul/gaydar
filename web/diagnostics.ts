import type { Bank, Likelihood, Snapshot } from './engine.js';
import { fixed, escapeHtml, marginals, palette, traces } from './plots.js';

export type Pane = 'Posterior' | 'Selection' | 'Likelihood' | 'History';
const panes: Pane[] = ['Posterior', 'Selection', 'Likelihood', 'History'];
export type Timing = { last: number; total: number; calls: number; memory: number };

export function nerd(bank: Bank, s: Snapshot, pane: Pane, selected: number | undefined, likelihood: Likelihood | null) {
  const last = s.history.filter(h => h.predictive !== null).at(-1);
  const best = Math.max(0, ...s.candidates.map(c => c.gain));
  const essPct = (s.ess / s.points * 100).toFixed(1);
  const tabs = panes.map(p => `<button type="button" class="button" data-pane="${p}"
    aria-pressed="${p === pane}">${p}</button>`).join('');
  let content: string;
  switch (pane) {
    case 'Posterior':
      content = `<section>
        <h3>Posterior marginals</h3>
        <p class="nerd-note">Standard latent units. Shading marks the central 90%; the line marks the mean.
        ${s.answered === 0 ? 'The curves show the prior until you give a model answer.' : ''}</p>
        ${marginals(bank.dimensions, s.dimensions)}
      </section>`;
      break;
    case 'Selection':
      content = `<section>
        <h3>Eligible candidates</h3>
        <p class="nerd-note">Gain is mutual information. Utility subtracts penalties for repeated themes and reading effort.
          ${s.history.length === 0 ? 'The first prompt is a fixed opening.' : ''}
          ${s.question !== null && bank.questions[s.question].kind === 'aside' ? 'The current intermission has zero weight.' : ''}</p>
        <div class="table-scroll"><table class="engine-table">
          <thead><tr><th scope="col">Question</th><th scope="col">Gain · bits</th><th scope="col">Utility</th></tr></thead>
          <tbody>${s.candidates.map(c => `<tr class="${c.question === s.question ? 'current' : ''}">
            <td><button type="button" class="text-action secondary" data-inspect="${c.question}">${escapeHtml(bank.questions[c.question].prompt)}</button></td>
            <td><span class="numerical">${fixed(c.gain, 3)}</span></td>
            <td><span class="numerical">${fixed(c.utility, 3)}${c.question === s.question ? ' · current' : ''}</span></td>
          </tr>`).join('')}</tbody>
        </table></div>
        ${s.candidates.length === 0 ? '<p class="nerd-note">No eligible questions left.</p>' : ''}
      </section>`;
      break;
    case 'Likelihood': {
      const picker = bank.questions.map((q, id) => q.kind === 'aside' ? '' :
        `<option value="${id}" ${id === selected ? 'selected' : ''}>${escapeHtml(q.prompt)}</option>`).join('');
      content = `<section>
        <h3>Response likelihood</h3>
        <label class="likelihood-picker">Inspect an item<select id="likelihood" data-likelihood>${picker}</select></label>
        ${likelihood ? `<p class="nerd-note">${escapeHtml(bank.dimensions[likelihood.axis])} varies from −3 to +3.
          The other coordinates are held at their current posterior means.</p>
          ${traces(likelihood.curves, 'Probability of each answer across the selected latent dimension', [0, 1], ['−3', 'θ', '+3'])}
          <ul class="legend">${likelihood.labels.map((label, i) =>
            `<li><i style="--trace:${palette[i]}"></i>${escapeHtml(label)}</li>`).join('')}</ul>`
          : '<p class="nerd-note" id="likelihood-status" role="status">Computing likelihood…</p>'}
      </section>`;
      break;
    }
    case 'History': {
      const h = s.history;
      const relative = [0, ...h.map(row => -Math.max(0, row.information))];
      const low = Math.min(-.3, Math.min(...relative) * 1.08);
      content = `<section>
        <h3>Entropy over time</h3>
        <p class="nerd-note">The plot shows posterior relative entropy as −KL(posterior ‖ prior), in bits.
          It can be compared across grid refinements. Current Shannon entropy of the grid weights is ${fixed(s.entropy, 3)} bits.</p>
        ${traces([relative], 'Negative relative entropy of posterior to prior over the session', [low, 0], ['Start', 'Prompt', String(h.length)])}
        <h3>Question selection history</h3>
        ${h.length ? `<div class="table-scroll"><table class="engine-table">
          <thead><tr><th scope="col">Prompt</th><th scope="col">Reply</th><th scope="col">Gain</th><th scope="col">Predictive p</th><th scope="col">Drift</th><th scope="col">ESS</th></tr></thead>
          <tbody>${h.map(row => {
            const item = bank.questions[row.question];
            const reply = row.reply === 'skip' ? 'Skip' : row.reply === 'unsure' ? 'Unsure' : item.kind === 'aside' ? 'Aside' : 'Used';
            return `<tr><td>${escapeHtml(item.id)}</td><td>${reply}</td><td>${fixed(row.gain, 3)}</td>
              <td>${row.predictive === null ? 'n/a' : fixed(row.predictive, 3)}</td>
              <td>${fixed(row.drift, 3)}</td><td><span class="numerical">${Math.round(row.ess)} / ${row.points}</span></td></tr>`;
          }).join('')}</tbody>
        </table></div>` : '<p class="nerd-note">Answer or skip a question to start the history.</p>'}
      </section>`;
      break;
    }
  }
  return `<div class="nerd">
    <h2>Inference inspector</h2>
    <div class="nerd-summary">
      <span>Grid entropy<strong>${fixed(s.entropy, 3)} bits</strong></span>
      <span>Effective points<strong>${Math.round(s.ess)} / ${s.points} · ${essPct}%</strong></span>
      <span>Best remaining gain<strong>${fixed(best, 3)} bits</strong></span>
      <span>Last mean drift<strong>${last ? fixed(last.drift, 3) : 'n/a'}</strong></span>
    </div>
    ${s.ess < s.min_ess ? '<p class="nerd-note">Low effective sample size. Posterior summaries may be sensitive to the integration grid.</p>' : ''}
    <nav class="nerd-tabs" aria-label="Engine views">${tabs}</nav>
    ${content}
  </div>`;
}

export function monitor(s: Snapshot, t: Timing) {
  const mib = (bytes: number) => `${fixed(bytes / 1024 ** 2, 2)} MiB`;
  const count = (n: number) => n.toLocaleString();
  return `<div class="monitor"><h2>Session resources</h2>
    <dl>
      <dt>Backend</dt><dd>Rust · WebAssembly</dd>
      <dt>Last session operation</dt><dd>${fixed(t.last)} ms</dd>
      <dt>Total session operations</dt><dd>${fixed(t.total)} ms</dd>
      <dt>Session calls</dt><dd>${count(t.calls)}</dd>
      <dt>Posterior updates</dt><dd>${s.updates}</dd>
      <dt>Integration grid</dt><dd>${count(s.points)} points</dd>
      <dt>Grid refinements</dt><dd>${s.refinements}</dd>
      <dt>Item likelihood rows evaluated</dt><dd>${count(s.evaluations)}</dd>
      <dt>Engine buffers (estimate)</dt><dd>${mib(s.bytes)}</dd>
      <dt>Wasm linear memory</dt><dd>${mib(t.memory)}</dd>
    </dl>
    <p>Timing includes Rust and JSON decoding in the worker. Buffer sizes are estimates for the session alone.
    Wasm memory can stay allocated after a restart.</p></div>`;
}
