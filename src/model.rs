use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

pub const D: usize = 8;
pub type Theta = [f64; D];
pub const MAX_OPTIONS: usize = 5;
// Hand-set uniform response mixture, not an estimated lapse rate.
pub const LAPSE: f64 = 0.08;

#[derive(Deserialize)]
pub struct Bank {
    pub version: String,
    pub dimensions: [String; D],
    pub questions: Vec<Question>,
}

#[derive(Deserialize, Serialize)]
pub struct Question {
    pub id: String,
    pub family: String,
    pub prompt: String,
    pub detail: String,
    pub options: Vec<String>,
    pub shuffle: bool,
    pub effort: f64,
    pub follow: Option<Follow>,
    pub model: Model,
}

#[derive(Deserialize, Serialize)]
pub struct Follow {
    pub id: String,
    pub at_least: usize,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Model {
    Graded { a: Theta, b: Vec<f64> },
    Nominal { a: Vec<Theta>, b: Vec<f64> },
    Aside,
}

pub fn bank() -> &'static Bank {
    static BANK: OnceLock<Bank> = OnceLock::new();
    BANK.get_or_init(|| {
        serde_json::from_str(include_str!("../model/questions.json")).expect("embedded item bank")
    })
}

pub fn dot(a: &Theta, b: &Theta) -> f64 {
    a.iter().zip(b).map(|(a, b)| a * b).sum()
}

pub fn sigmoid(x: f64) -> f64 {
    if x >= 0.0 {
        1.0 / (1.0 + (-x).exp())
    } else {
        let z = x.exp();
        z / (1.0 + z)
    }
}

impl Question {
    pub fn probs(&self, theta: &Theta) -> [f64; MAX_OPTIONS] {
        let k = self.options.len();
        let mut p = [0.0; MAX_OPTIONS];
        match &self.model {
            Model::Graded { a, b } => {
                let eta = dot(a, theta);
                p[0] = sigmoid(b[0] - eta);
                // subtracting two nearly equal sigmoids loses the tail; factor the difference
                for j in 1..k - 1 {
                    p[j] =
                        sigmoid(eta - b[j - 1]) * sigmoid(b[j] - eta) * -(b[j - 1] - b[j]).exp_m1();
                }
                p[k - 1] = sigmoid(eta - b[k - 2]);
            }
            Model::Nominal { a, b } => {
                for j in 0..k {
                    p[j] = dot(&a[j], theta) + b[j];
                }
                let max = p[..k].iter().copied().fold(f64::NEG_INFINITY, f64::max);
                for v in &mut p[..k] {
                    *v = (*v - max).exp();
                }
                let z: f64 = p[..k].iter().sum();
                for v in &mut p[..k] {
                    *v /= z;
                }
            }
            Model::Aside => {
                p[..k].fill(1.0 / k as f64);
                return p;
            }
        }
        for v in &mut p[..k] {
            *v = (1.0 - LAPSE) * *v + LAPSE / k as f64;
        }
        p
    }

    pub fn informative(&self) -> bool {
        !matches!(self.model, Model::Aside)
    }

    pub fn axis(&self) -> usize {
        let strength = |i: usize| match &self.model {
            Model::Graded { a, .. } => a[i].abs(),
            Model::Nominal { a, .. } => {
                let mu = a.iter().map(|a| a[i]).sum::<f64>() / a.len() as f64;
                a.iter().map(|a| (a[i] - mu).powi(2)).sum()
            }
            Model::Aside => 0.0,
        };
        (0..D)
            .map(|i| (i, strength(i)))
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .unwrap()
            .0
    }
}

pub fn index(theta: &Theta) -> f64 {
    // The index is an arbitrary display transform, not an orientation probability.
    let peak = (0..6)
        .map(|d| theta[d] + 0.30 * theta[6 + d / 3])
        .fold(f64::NEG_INFINITY, f64::max);
    100.0 * sigmoid(peak - 1.0)
}

#[derive(Clone)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    pub fn unit(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut x = self.0;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((x ^ (x >> 31)) >> 11) as f64 * (1.0 / (1_u64 << 53) as f64)
    }
}

fn radical_inverse(mut i: usize, base: usize) -> f64 {
    let mut p = 0.0;
    let mut place = 1.0 / base as f64;
    while i != 0 {
        p += (i % base) as f64 * place;
        i /= base;
        place /= base as f64;
    }
    p
}

pub fn samples(n: usize, seed: u64) -> Vec<Theta> {
    const PRIMES: [usize; D] = [2, 3, 5, 7, 11, 13, 17, 19];
    let mut rng = Rng::new(seed);
    let shifts: Theta = std::array::from_fn(|_| rng.unit());
    let mut points = Vec::with_capacity(n);
    for i in 1..=n {
        let u: Theta = std::array::from_fn(|d| (radical_inverse(i, PRIMES[d]) + shifts[d]).fract());
        let mut theta = [0.0; D];
        // Box–Muller: each pair of shifted Halton coordinates gives two normals.
        for d in (0..D).step_by(2) {
            // A shifted coordinate can land on zero; keep log(u) finite.
            let r = (-2.0 * u[d].max(1e-15).ln()).sqrt();
            let (sin, cos) = (std::f64::consts::TAU * u[d + 1]).sin_cos();
            theta[d] = r * cos;
            theta[d + 1] = r * sin;
        }
        points.push(theta);
    }
    points
}
