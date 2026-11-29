# gaydar

An adaptive questionnaire about your own attraction, dressed up as a small
desktop. The radar index is a made-up score, not an orientation label. Open
nerdmode if you want to see what the model is doing.

## Run

For the browser version, install Rust, Node and npm:

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev
```

Open http://127.0.0.1:4173, or serve `dist/` from a static HTTP server.
The TypeScript desktop talks to a Rust/WebAssembly engine in a worker.
There is no application backend.

For the native CLI:

```sh
cargo run --release --locked
cargo install --path . --locked
man -l docs/gaydar.1
```

Use the displayed answer number, `u` (unsure), `s` (skip), `stats`,
`end` (after four model answers), or `q`.

## Desktop

The questionnaire supports number keys when focused. Nerdmode shows
posterior marginals, likelihood curves, candidate rankings and history
during the session. The terminal has a `help` command; Apps also contains
the manual and system monitor.

Drag titlebars to move windows and the bottom-right corner to resize.
With a titlebar focused, Alt + arrows moves it; Alt + Shift + arrows
resizes it. On small screens, switch apps from the taskbar.

Answers and results stay in memory: no accounts, analytics, server
inference or browser storage. Reloading or quitting discards the session.
The optional PNG card contains the index and interval, not individual
answers or the dimension breakdown.

## Model

An eight-dimensional item-response model separates romantic and sexual
attraction. The engine updates weights in log space, integrates over a
shifted Halton grid and ranks eligible questions by mutual information.
The [model notes](docs/model.md) cover the equations and numerical choices.

The [question bank](model/questions.json) is hand-tuned, not fitted to
participants. Neither the questionnaire nor the score is scientifically
validated. The model omits much of how people describe attraction, gender
and identity.

```sh
npm test
cargo run --release --locked -- --profiles
cargo run --release --locked -- --simulate romantic_little_sexual --seed 17 --runs 32
```

Simulations generate and fit answers under the same model. Their RMSE,
interval coverage, effective point counts and stopping reasons describe
synthetic runs, not accuracy on people.

MIT ([LICENSE](LICENSE)). The bundled terminal font is derived from IBM
Plex Mono ([SIL OFL](web/font-license.txt)). To redraw the pixel assets,
run `python scripts/pixels.py` with Pillow installed.
