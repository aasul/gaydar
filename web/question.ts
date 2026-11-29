import { icon } from './desktop.js';
import type { Bank, Snapshot, Stop } from './engine.js';
import { histogram, escapeHtml, marginals } from './plots.js';

const stops: Record<Stop, string> = { converged: 'Estimate settled', budget: 'Prompt limit reached',
  pool: 'Question pool exhausted', manual: 'Ended early' };

export function quiz(bank: Bank, s: Snapshot) {
  if (s.stop) return results(bank, s, s.stop);
  const id = s.question!;
  const q = bank.questions[id];
  const done = s.history.length;
  return `<div class="question-page">
    <div class="progress">
      <div class="progress-label"><span>ADAPTIVE QUESTIONNAIRE</span><span aria-hidden="true">${String(done + 1).padStart(2, '0')} / ${s.limit}</span></div>
      <div class="progress-meter" role="progressbar" aria-label="Questionnaire progress" aria-valuemin="0"
        aria-valuemax="${s.limit}" aria-valuenow="${done + 1}" aria-valuetext="Question ${done + 1} of up to ${s.limit}"
        style="grid-template-columns: repeat(${s.limit}, minmax(0, 1fr))">
        ${Array.from({ length: s.limit }, (_, i) => `<i class="${i < done ? 'done' : i === done ? 'current' : ''}"></i>`).join('')}
      </div>
    </div>
    <div class="question-content">
      <h1 class="wordmark">${icon('heart')}<img src="./wordmark.png" alt="gaydar." width="62" height="15"></h1>
      <p class="subtitle">A questionnaire about attraction that picks its own questions. For fun.</p>
      <h2 class="question" id="question" tabindex="-1"><small>Q${done + 1}.</small> ${escapeHtml(q.prompt)}</h2>
      ${q.detail ? `<p class="question-detail" id="question-detail">${escapeHtml(q.detail)}</p>` : ''}
      <div class="answers ${q.kind}" role="group" aria-labelledby="question" ${q.detail ? 'aria-describedby="question-detail"' : ''}>
      ${s.order.map((option, i) => `<button class="answer" type="button" data-answer="${option}" aria-keyshortcuts="${i + 1}">
        <span class="answer-key" aria-hidden="true">${i + 1}</span>
        <span class="answer-copy">${escapeHtml(q.options[option])}</span></button>`).join('')}
      </div>
      <div class="question-actions">
        <button class="text-action" type="button" data-answer="-1">Skip question →</button>
        ${q.kind === 'aside' ? '' : '<button class="text-action secondary" type="button" data-answer="-2">Unsure</button>'}
        ${s.answered >= s.min_result ? '<button class="text-action secondary finish" type="button" data-quiz="finish">Finish early</button>' : ''}
      </div>
    </div>
    <footer class="statusline"><span>LOCAL INFERENCE <span aria-hidden="true">·</span> PRIVATE SESSION</span></footer>
  </div>`;
}

function results(bank: Bank, s: Snapshot, stop: Stop) {
  if (!s.index) return `<div class="empty-result">
    <h1 tabindex="-1">Session ended</h1>
    <p>${stops[stop]}. You gave ${s.answered} model answers. A result needs at least ${s.min_result}.</p>
    <div><button class="button primary" type="button" data-quiz="reset">Start again</button></div>
  </div>`;
  const score = s.index;
  return `<div class="results">
    <section class="results-lead" aria-labelledby="result-heading">
      <div><h1 id="result-heading" tabindex="-1">Radar index</h1>
        <div class="score">${Math.round(score.mean)}<small>/ 100</small></div>
        <p class="interval">90% model interval [${Math.round(score.low)}, ${Math.round(score.high)}]</p>
      </div>
      <div class="score-plot">${histogram(score, 'Posterior distribution of the radar index on a zero to 100 scale', 0, 100)}</div>
    </section>
    <p class="results-copy">A made-up score for the strongest attraction signal in your answers. It isn't an orientation label.</p>
    <div class="result-actions">
      <button class="button primary" type="button" data-quiz="card" aria-expanded="false" aria-controls="result-card">Make result card</button>
      <button class="button" type="button" data-quiz="reset">Start again</button>
    </div>
    <p class="result-note">${stops[stop]} · ${s.answered} model answers. The card contains the index and interval.
    ${s.ess < s.min_ess ? 'The grid has a low effective sample size. Treat the intervals with extra care.' : ''}</p>
    <div class="result-card" id="result-card" hidden></div>
    <section aria-labelledby="breakdown">
      <h2 id="breakdown">Attraction breakdown</h2>
      <p class="nerd-note">Latent standard units. Shading marks the central 90% interval.</p>
      ${marginals(bank.dimensions, s.dimensions)}
    </section>
    <details class="result-technical">
      <summary>How the index was calculated</summary>
      <p>For each posterior sample, each gender-specific value gets 0.30 times the matching romantic or sexual intensity.
      The largest of those six values becomes <var>m</var>. A sigmoid maps it to the index,
      <code>100 / (1 + exp(1 − m))</code>. The displayed score is the posterior mean of that transformed quantity.</p>
      <p>The item weights were set by hand. The intervals describe uncertainty within this model and can be wide,
      especially after an early finish. Strong signals in a single dimension are sufficient for a high index.</p>
      <button class="text-action" type="button" data-app="nerd">Inspect in nerdmode →</button>
      <button class="text-action secondary" type="button" data-doc="model">Read model notes</button>
    </details>
  </div>`;
}

export function resultCard(s: Snapshot) {
  if (!s.index || !s.stop) return Promise.resolve(null);
  const { mean, low, high } = s.index;
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 530;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = '#59aaa0';
  ctx.fillRect(0, 0, 900, 530);
  ctx.fillStyle = '#326862';
  for (let y = 6; y < 530; y += 11) {
    for (let x = 6; x < 900; x += 11) ctx.fillRect(x, y, 1, 1);
  }
  ctx.fillStyle = '#141414';
  ctx.fillRect(47, 45, 822, 447);
  ctx.fillStyle = '#f5f0e5';
  ctx.fillRect(42, 40, 811, 436);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 6;
  ctx.strokeRect(42, 40, 811, 436);
  ctx.fillStyle = '#ba9ce7';
  ctx.fillRect(45, 43, 805, 53);
  ctx.fillStyle = '#141414';
  ctx.fillRect(45, 96, 805, 5);
  ctx.font = 'bold 25px monospace';
  ctx.fillText('gaydar · Results', 69, 79);
  ctx.font = 'bold 24px monospace';
  ctx.fillText('RADAR INDEX', 72, 153);
  ctx.font = '900 146px sans-serif';
  const score = String(Math.round(mean));
  ctx.fillText(score, 63, 298);
  const width = ctx.measureText(score).width;
  ctx.font = 'bold 31px monospace';
  ctx.fillText('/ 100', 83 + width, 297);
  ctx.fillStyle = '#f67da8';
  ctx.fillRect(72, 334, 751, 7);
  ctx.fillStyle = '#141414';
  ctx.font = '22px monospace';
  ctx.fillText(`90% model interval  [${Math.round(low)}, ${Math.round(high)}]`, 72, 385);
  ctx.font = '20px monospace';
  ctx.fillText('Entertainment index · self-reported attraction', 72, 435);
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
}
