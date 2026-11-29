mod model;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub use model::{Bank, D, Question, Rng, Theta, bank};
use model::{MAX_OPTIONS, index, samples};
use serde::Serialize;

pub const POINTS: usize = 4096;
pub const MIN_RESULT: usize = 4;
pub const MIN_ADAPTIVE: usize = 10;
pub const MAX_QUESTIONS: usize = 16;
// Stopping thresholds are heuristics; see docs/model.md.
const MIN_GAIN: f64 = 0.19;
const MAX_DRIFT: f64 = 0.16;
pub const MIN_ESS: f64 = 96.0;
const MAX_POINTS: usize = 32_768;
const BINS: usize = 29;

#[derive(Clone, Copy, Serialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Reply {
    Answer(usize),
    Unsure,
    Skip,
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum Stop {
    Converged,
    Budget,
    Pool,
    Manual,
}

#[derive(Clone, Serialize)]
pub struct History {
    pub question: usize,
    pub reply: Reply,
    pub gain: f64,
    pub utility: f64,
    pub predictive: Option<f64>,
    pub entropy: f64,
    pub information: f64,
    pub ess: f64,
    pub points: usize,
    pub drift: f64,
}

#[derive(Clone, Serialize)]
pub struct Candidate {
    pub question: usize,
    pub gain: f64,
    pub utility: f64,
}

#[derive(Serialize)]
pub struct Marginal {
    pub mean: f64,
    pub low: f64,
    pub high: f64,
    pub bins: Vec<f64>,
}

#[derive(Serialize)]
pub struct Likelihood {
    pub axis: usize,
    pub x: Vec<f64>,
    pub curves: Vec<Vec<f64>>,
    pub labels: Vec<String>,
}

#[derive(Serialize)]
pub struct Snapshot<'a> {
    pub question: Option<usize>,
    pub order: &'a [usize],
    pub answered: usize,
    pub limit: usize,
    pub min_result: usize,
    pub stop: Option<Stop>,
    pub entropy: f64,
    pub information: f64,
    pub prior_entropy: f64,
    pub ess: f64,
    pub points: usize,
    pub initial_points: usize,
    pub min_ess: f64,
    pub refinements: usize,
    pub dimensions: Vec<Marginal>,
    pub index: Option<Marginal>,
    pub candidates: &'a [Candidate],
    pub history: &'a [History],
    pub likelihood: Option<Likelihood>,
    pub bytes: usize,
    pub evaluations: u64,
    pub updates: usize,
}

struct Row {
    p: [f64; MAX_OPTIONS],
    h: f64,
}

impl Row {
    fn new(q: &Question, theta: &Theta) -> Self {
        let p = q.probs(theta);
        Self {
            p,
            h: -p.iter().copied().map(xlogx).sum::<f64>(),
        }
    }
}

pub struct Session {
    seed: u64,
    initial_points: usize,
    theta: Vec<Theta>,
    weights: Vec<f64>,
    log_weights: Vec<f64>,
    log_prior: Vec<f64>,
    tables: Vec<Vec<Row>>,
    sorted: [Vec<usize>; D],
    scores: Vec<f64>,
    score_order: Vec<usize>,
    history: Vec<History>,
    candidates: Vec<Candidate>,
    question: Option<usize>,
    order: Vec<usize>,
    mean: Theta,
    answered: usize,
    entropy: f64,
    prior_entropy: f64,
    information: f64,
    refinements: usize,
    ess: f64,
    evaluations: u64,
    stop: Option<Stop>,
    rng: Rng,
}

fn xlogx(x: f64) -> f64 {
    if x > 0.0 { x * x.log2() } else { 0.0 }
}

fn logsumexp(xs: &[f64]) -> f64 {
    let max = xs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    max + xs.iter().map(|x| (x - max).exp()).sum::<f64>().ln()
}

fn argsort(n: usize, value: impl Fn(usize) -> f64) -> Vec<usize> {
    let mut order: Vec<_> = (0..n).collect();
    order.sort_unstable_by(|&a, &b| value(a).total_cmp(&value(b)));
    order
}

fn make_tables(theta: &[Theta]) -> Vec<Vec<Row>> {
    bank()
        .questions
        .iter()
        .map(|q| {
            if q.informative() {
                theta.iter().map(|t| Row::new(q, t)).collect()
            } else {
                Vec::new()
            }
        })
        .collect()
}

impl Session {
    pub fn new(seed: u64, n: usize) -> Self {
        let n = n.clamp(256, MAX_POINTS);
        let theta = samples(n, seed);
        let sorted = std::array::from_fn(|d| argsort(n, |i| theta[i][d]));
        let scores: Vec<_> = theta.iter().map(index).collect();
        let score_order = argsort(n, |i| scores[i]);
        let tables = make_tables(&theta);
        let evaluations = tables.iter().map(|t| t.len() as u64).sum();
        let mut session = Self {
            seed,
            initial_points: n,
            theta,
            weights: vec![1.0 / n as f64; n],
            log_weights: vec![-(n as f64).ln(); n],
            log_prior: vec![-(n as f64).ln(); n],
            tables,
            sorted,
            scores,
            score_order,
            history: Vec::new(),
            candidates: Vec::new(),
            question: None,
            order: Vec::new(),
            mean: [0.0; D],
            answered: 0,
            entropy: (n as f64).log2(),
            prior_entropy: (n as f64).log2(),
            information: 0.0,
            refinements: 0,
            ess: n as f64,
            evaluations,
            stop: None,
            rng: Rng::new(seed ^ 0x57d74a43),
        };
        session.mean = session.means();
        session.rank();
        let opening = bank()
            .questions
            .iter()
            .position(|q| q.id == "crush-space")
            .unwrap();
        session.present(opening);
        session
    }

    pub fn question(&self) -> Option<usize> {
        self.question
    }
    pub fn order(&self) -> &[usize] {
        &self.order
    }
    pub fn answered(&self) -> usize {
        self.answered
    }
    pub fn history(&self) -> &[History] {
        &self.history
    }
    pub fn entropy(&self) -> f64 {
        self.entropy
    }
    pub fn ess(&self) -> f64 {
        self.ess
    }
    pub fn stop(&self) -> Option<Stop> {
        self.stop
    }

    fn present(&mut self, id: usize) {
        self.question = Some(id);
        let q = &bank().questions[id];
        self.order = (0..q.options.len()).collect();
        if q.shuffle {
            for i in (1..self.order.len()).rev() {
                let j = (self.rng.unit() * (i + 1) as f64) as usize;
                self.order.swap(i, j);
            }
        }
    }

    fn means(&self) -> Theta {
        let mut mu = [0.0; D];
        for (theta, &w) in self.theta.iter().zip(&self.weights) {
            for d in 0..D {
                mu[d] += w * theta[d];
            }
        }
        mu
    }

    fn gain(&self, id: usize) -> f64 {
        let mut p = [0.0; MAX_OPTIONS];
        let mut h = 0.0;
        for (row, &w) in self.tables[id].iter().zip(&self.weights) {
            for (sum, p_a) in p.iter_mut().zip(row.p) {
                *sum += w * p_a;
            }
            h += w * row.h;
        }
        // I(theta; answer) = H(answer) - E[H(answer | theta)]
        (-p.into_iter().map(xlogx).sum::<f64>() - h).max(0.0)
    }

    fn rank(&mut self) {
        let pool = &bank().questions;
        self.candidates.clear();
        for (id, q) in pool.iter().enumerate() {
            if !q.informative() || self.history.iter().any(|h| h.question == id) {
                continue;
            }
            if let Some(f) = &q.follow
                && !self.history.iter().any(|h| {
                    pool[h.question].id == f.id
                        && matches!(h.reply, Reply::Answer(a) if a >= f.at_least)
                })
            {
                continue;
            }
            let gain = self.gain(id);
            let repeats = self
                .history
                .iter()
                .filter(|h| pool[h.question].family == q.family)
                .count();
            // Soft penalties keep closely related and longer items from dominating.
            let utility = gain - 0.018 * (repeats as f64).min(3.0) - 0.04 * (q.effort - 1.0);
            self.candidates.push(Candidate {
                question: id,
                gain,
                utility,
            });
        }
        self.candidates.sort_by(|a, b| {
            b.utility
                .total_cmp(&a.utility)
                .then(a.question.cmp(&b.question))
        });
    }

    fn normalize(&mut self) {
        let norm = logsumexp(&self.log_weights);
        for (lw, w) in self.log_weights.iter_mut().zip(&mut self.weights) {
            *lw -= norm;
            *w = lw.exp();
        }
        self.entropy = -self.weights.iter().copied().map(xlogx).sum::<f64>();
        self.information = self
            .weights
            .iter()
            .zip(&self.log_weights)
            .zip(&self.log_prior)
            .map(|((&w, &lw), &lp)| w * (lw - lp))
            .sum::<f64>()
            / std::f64::consts::LN_2;
        self.ess = 1.0 / self.weights.iter().map(|w| w * w).sum::<f64>();
    }

    fn refine_grid(&mut self) {
        let n = (2 * self.theta.len()).min(MAX_POINTS);
        let mu = self.means().map(|x| x.clamp(-2.5, 2.5));
        let mut scale = [0.0; D];
        for (theta, &w) in self.theta.iter().zip(&self.weights) {
            for d in 0..D {
                scale[d] += w * (theta[d] - mu[d]).powi(2);
            }
        }
        let scale = scale.map(|v| v.sqrt().clamp(0.7, 1.2));
        self.refinements += 1;
        let other_seed = self.seed ^ (self.refinements as u64).wrapping_mul(0xbf58476d1ce4e5b9);
        let half = n / 2;
        self.theta = samples(half, self.seed);
        self.theta.extend(
            samples(n - half, other_seed)
                .into_iter()
                .map(|z| std::array::from_fn(|i| mu[i] + scale[i] * z[i])),
        );
        self.sorted = std::array::from_fn(|d| argsort(n, |i| self.theta[i][d]));
        self.scores = self.theta.iter().map(index).collect();
        self.score_order = argsort(n, |i| self.scores[i]);
        self.tables = make_tables(&self.theta);
        self.evaluations += self.tables.iter().map(|t| t.len() as u64).sum::<u64>();

        // balance heuristic: half the mesh still comes from the prior, which bounds p/q
        let mix = half as f64 / n as f64;
        self.log_prior = self
            .theta
            .iter()
            .map(|theta| {
                let ratio = (0..D)
                    .map(|i| {
                        let z = (theta[i] - mu[i]) / scale[i];
                        0.5 * (theta[i].powi(2) - z.powi(2)) - scale[i].ln()
                    })
                    .sum::<f64>();
                -logsumexp(&[mix.ln(), (1.0 - mix).ln() + ratio])
            })
            .collect();
        let norm = logsumexp(&self.log_prior);
        for lw in &mut self.log_prior {
            *lw -= norm;
        }
        self.prior_entropy =
            -self.log_prior.iter().map(|&lw| lw.exp() * lw).sum::<f64>() / std::f64::consts::LN_2;
        self.log_weights.clone_from(&self.log_prior);
        for h in &self.history {
            if let Reply::Answer(a) = h.reply
                && bank().questions[h.question].informative()
            {
                for (lw, row) in self.log_weights.iter_mut().zip(&self.tables[h.question]) {
                    *lw += row.p[a].ln();
                }
            }
        }
        self.weights.resize(n, 0.0);
        self.normalize();
    }

    pub fn update(&mut self, id: usize, reply: Reply) -> Result<(), &'static str> {
        let pool = &bank().questions;
        if self.question != Some(id) {
            return Err("that question is no longer active");
        }
        let q = &pool[id];
        if matches!(reply, Reply::Answer(a) if a >= q.options.len()) {
            return Err("no such answer");
        }
        let candidate = self.candidates.iter().find(|c| c.question == id);
        let (gain, utility) = candidate.map_or((0.0, 0.0), |c| (c.gain, c.utility));
        let mut predictive = None;
        if let Reply::Answer(a) = reply
            && q.informative()
        {
            let mut p = 0.0;
            for ((row, lw), w) in self.tables[id]
                .iter()
                .zip(&mut self.log_weights)
                .zip(&self.weights)
            {
                p += w * row.p[a];
                *lw += row.p[a].ln();
            }
            predictive = Some(p);
            self.normalize();
            self.answered += 1;
        }
        self.history.push(History {
            question: id,
            reply,
            gain,
            utility,
            predictive,
            entropy: self.entropy,
            information: self.information,
            ess: self.ess,
            points: self.theta.len(),
            drift: 0.0,
        });
        if predictive.is_some() {
            while self.ess < MIN_ESS && (self.theta.len() < MAX_POINTS || self.refinements == 0) {
                self.refine_grid();
            }
            let old = self.mean;
            self.mean = self.means();
            let last = self.history.last_mut().unwrap();
            last.drift = (self
                .mean
                .iter()
                .zip(old)
                .map(|(a, b)| (a - b).powi(2))
                .sum::<f64>()
                / D as f64)
                .sqrt();
            last.entropy = self.entropy;
            last.information = self.information;
            last.ess = self.ess;
            last.points = self.theta.len();
        }
        self.rank();
        let settled = self.answered >= MIN_ADAPTIVE
            && self.ess >= MIN_ESS
            && self.candidates.iter().all(|c| c.gain < MIN_GAIN)
            && self
                .history
                .iter()
                .rev()
                .filter(|h| h.predictive.is_some())
                .take(3)
                .all(|h| h.drift < MAX_DRIFT && h.points == self.theta.len());
        if self.history.len() >= MAX_QUESTIONS {
            self.finish_with(Stop::Budget);
        } else if self.candidates.is_empty() {
            self.finish_with(Stop::Pool);
        } else if settled {
            self.finish_with(Stop::Converged);
        } else if self.history.len() == 5 {
            let aside = pool.iter().position(|q| !q.informative()).unwrap();
            self.present(aside);
        } else {
            self.present(self.candidates[0].question);
        }
        Ok(())
    }

    fn finish_with(&mut self, why: Stop) {
        self.question = None;
        self.order.clear();
        self.stop = Some(why);
    }

    pub fn finish(&mut self) -> Result<(), &'static str> {
        if self.stop.is_none() && self.answered >= MIN_RESULT {
            self.finish_with(Stop::Manual);
            Ok(())
        } else {
            Err("finish is available after four model answers")
        }
    }

    fn marginal(
        &self,
        order: &[usize],
        value: impl Fn(usize) -> f64,
        min: f64,
        max: f64,
    ) -> Marginal {
        let mut bins = vec![0.0; BINS];
        let mut mass = 0.0;
        let mut low = None;
        let mut high = None;
        let mut mean = 0.0;
        for &i in order {
            let x = value(i);
            let w = self.weights[i];
            let j = (((x - min) / (max - min) * BINS as f64) as usize).min(BINS - 1);
            bins[j] += w;
            mass += w;
            mean += w * x;
            if mass >= 0.05 && low.is_none() {
                low = Some(x);
            }
            if mass >= 0.95 && high.is_none() {
                high = Some(x);
            }
        }
        Marginal {
            mean,
            low: low.unwrap_or(min),
            high: high.unwrap_or(max),
            bins,
        }
    }

    pub fn likelihood(&self, id: usize) -> Option<Likelihood> {
        let q = bank().questions.get(id).filter(|q| q.informative())?;
        let axis = q.axis();
        let mut theta = self.mean;
        let x: Vec<_> = (0..=60).map(|i| -3.0 + 0.1 * f64::from(i)).collect();
        let mut curves = vec![Vec::with_capacity(x.len()); q.options.len()];
        for &v in &x {
            theta[axis] = v;
            for (curve, p) in curves.iter_mut().zip(q.probs(&theta)) {
                curve.push(p);
            }
        }
        Some(Likelihood {
            axis,
            x,
            curves,
            labels: q.options.clone(),
        })
    }

    pub fn snapshot(&self) -> Snapshot<'_> {
        let dimensions = (0..D)
            .map(|d| self.marginal(&self.sorted[d], |i| self.theta[i][d], -3.0, 3.0))
            .collect();
        let index = (self.answered >= MIN_RESULT)
            .then(|| self.marginal(&self.score_order, |i| self.scores[i], 0.0, 100.0));
        // data buffers we own, excluding the static item bank and allocator overhead
        let bytes = std::mem::size_of::<Self>()
            + self.theta.capacity() * std::mem::size_of::<Theta>()
            + (self.weights.capacity()
                + self.log_weights.capacity()
                + self.log_prior.capacity()
                + self.scores.capacity())
                * 8
            + (self.sorted.iter().map(Vec::capacity).sum::<usize>()
                + self.score_order.capacity()
                + self.order.capacity())
                * std::mem::size_of::<usize>()
            + self.tables.capacity() * std::mem::size_of::<Vec<Row>>()
            + self
                .tables
                .iter()
                .map(|t| t.capacity() * std::mem::size_of::<Row>())
                .sum::<usize>()
            + self.history.capacity() * std::mem::size_of::<History>()
            + self.candidates.capacity() * std::mem::size_of::<Candidate>();
        Snapshot {
            question: self.question,
            order: &self.order,
            answered: self.answered,
            limit: MAX_QUESTIONS,
            min_result: MIN_RESULT,
            stop: self.stop,
            entropy: self.entropy,
            information: self.information,
            prior_entropy: self.prior_entropy,
            ess: self.ess,
            points: self.theta.len(),
            initial_points: self.initial_points,
            min_ess: MIN_ESS,
            refinements: self.refinements,
            dimensions,
            index,
            candidates: &self.candidates,
            history: &self.history,
            likelihood: self.question.and_then(|id| self.likelihood(id)),
            bytes,
            evaluations: self.evaluations,
            updates: self.answered,
        }
    }
}

#[cfg(test)]
mod tests;
