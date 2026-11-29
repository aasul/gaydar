use super::*;
use crate::model::{LAPSE, Model};

#[test]
fn book_is_well_formed() {
    let qs = &bank().questions;
    let mut ids = std::collections::HashSet::new();
    assert_eq!(qs.iter().filter(|q| !q.informative()).count(), 1);
    for q in qs {
        assert!(ids.insert(&q.id) && !q.prompt.is_empty() && !q.family.is_empty());
        assert!((2..=MAX_OPTIONS).contains(&q.options.len()));
        assert!(q.options.iter().all(|x| !x.trim().is_empty()));
        assert!(q.effort.is_finite() && q.effort >= 1.0);
        match &q.model {
            Model::Graded { a, b } => {
                assert!(a.iter().chain(b).all(|x| x.is_finite()));
                assert!(a.iter().any(|x| *x != 0.0));
                assert_eq!(b.len() + 1, q.options.len());
                assert!(b.windows(2).all(|pair| pair[0] < pair[1]));
            }
            Model::Nominal { a, b } => {
                assert_eq!(b.len(), q.options.len());
                assert_eq!(a.len(), b.len());
                assert!(a.iter().flatten().chain(b).all(|x| x.is_finite()));
            }
            Model::Aside => {}
        }
        if let Some(f) = &q.follow {
            let parent = qs.iter().find(|p| p.id == f.id).unwrap();
            assert!(parent.follow.is_none() && parent.informative());
            assert!(f.at_least < parent.options.len());
        }
        for theta in [[0.0; D], [1e4; D], [-1e4; D], [0.3; D]] {
            let p = q.probs(&theta);
            assert!((p.iter().sum::<f64>() - 1.0).abs() < 1e-12, "{}", q.id);
            assert!(
                p[..q.options.len()]
                    .iter()
                    .all(|&v| v >= LAPSE / q.options.len() as f64)
            );
        }
    }
}

#[test]
fn posterior_and_mutual_information_agree_with_direct_calculation() {
    let mut s = Session::new(0, 1024);
    let id = s.question().unwrap();
    let q = &bank().questions[id];
    let h = s.entropy;
    let n = s.weights.len() as f64;
    let mut expected = 0.0;
    for a in 0..q.options.len() {
        let l: Vec<_> = s.theta.iter().map(|t| q.probs(t)[a]).collect();
        let z: f64 = l.iter().sum();
        let post_h = -l.iter().map(|p| xlogx(p / z)).sum::<f64>();
        expected += z / n * post_h;
    }
    assert!((s.gain(id) - (h - expected)).abs() < 1e-11);
    let l: Vec<_> = s.theta.iter().map(|t| q.probs(t)[4]).collect();
    let z: f64 = l.iter().sum();
    s.update(id, Reply::Answer(4)).unwrap();
    assert!((s.weights.iter().sum::<f64>() - 1.0).abs() < 1e-12);
    assert!(
        s.weights
            .iter()
            .zip(l)
            .all(|(w, p)| (w - p / z).abs() < 1e-13)
    );
    assert!(s.mean[6] > 0.65);
    assert!((s.history[0].predictive.unwrap() - z / n).abs() < 1e-13);
    assert!((s.ess - 1.0 / s.weights.iter().map(|w| w * w).sum::<f64>()).abs() < 1e-9);
}

#[test]
fn skip_unsure_and_aside_leave_the_posterior_alone() {
    let mut s = Session::new(42, 256);
    let old = s.weights.clone();
    let parent = s.question().unwrap();
    assert!(s.update(parent, Reply::Answer(42)).is_err());
    assert!(s.finish().is_err());
    for i in 0..MAX_QUESTIONS {
        let id = s.question().unwrap();
        assert!(!s.history.iter().any(|h| h.question == id));
        let reply = if i == 5 {
            assert_eq!(bank().questions[id].id, "intermission");
            Reply::Answer(0)
        } else if i % 2 == 0 {
            Reply::Skip
        } else {
            Reply::Unsure
        };
        s.update(id, reply).unwrap();
    }
    assert_eq!(s.stop(), Some(Stop::Budget));
    assert_eq!(s.weights, old);
    assert_eq!(s.answered(), 0);
    assert!(s.snapshot().index.is_none());
    assert!(s.update(parent, Reply::Answer(0)).is_err());
}

#[test]
fn followups_unlock_and_manual_finish_clears_question() {
    let id = bank()
        .questions
        .iter()
        .position(|q| q.id == "crush-day")
        .unwrap();
    let mut s = Session::new(10, 256);
    assert!(!s.candidates.iter().any(|c| c.question == id));
    s.update(s.question().unwrap(), Reply::Answer(2)).unwrap();
    assert!(s.candidates.iter().any(|c| c.question == id));
    assert_eq!(s.question(), Some(s.candidates[0].question));
    for _ in 0..3 {
        s.update(s.question().unwrap(), Reply::Answer(1)).unwrap();
    }
    s.finish().unwrap();
    assert_eq!(s.stop(), Some(Stop::Manual));
    assert!(s.question().is_none());
    assert!(s.snapshot().index.is_some());
}

#[test]
fn candidate_likelihoods_and_intervals_are_coherent() {
    let mut s = Session::new(13, 1024);
    while let Some(id) = s.question() {
        if let Some(l) = s.likelihood(id) {
            for i in 0..l.x.len() {
                assert!((l.curves.iter().map(|p| p[i]).sum::<f64>() - 1.0).abs() < 1e-12);
            }
        }
        s.update(id, Reply::Answer(s.order()[0])).unwrap();
    }
    let snap = s.snapshot();
    assert!(snap.refinements > 0 && snap.points > snap.initial_points);
    assert!((s.log_prior.iter().map(|x| x.exp()).sum::<f64>() - 1.0).abs() < 1e-12);
    assert!(snap.information.is_finite() && snap.information >= 0.0);
    assert!(
        snap.ess.is_finite() && snap.ess > 10.0,
        "ESS {} on grid {}",
        snap.ess,
        snap.points
    );
    for m in snap.dimensions.into_iter().chain(snap.index) {
        assert!(m.mean.is_finite() && m.low.is_finite() && m.high.is_finite());
        assert!(m.low <= m.high);
        assert!((m.bins.iter().sum::<f64>() - 1.0).abs() < 1e-12);
    }
}

#[test]
fn fixed_sequence_is_stable_against_a_larger_quadrature() {
    let mut a = Session::new(23, 4096);
    let mut b = Session::new(23, 16_384);
    for i in 0..12 {
        let id = a.question().unwrap();
        b.present(id);
        let reply = Reply::Answer(i % bank().questions[id].options.len());
        a.update(id, reply).unwrap();
        b.update(id, reply).unwrap();
    }
    assert!(
        a.mean
            .into_iter()
            .zip(b.mean)
            .all(|(x, y)| (x - y).abs() < 0.12)
    );
    assert!((a.snapshot().index.unwrap().mean - b.snapshot().index.unwrap().mean).abs() < 2.0);
}

#[test]
fn index_is_symmetric_in_gender_and_does_not_require_both_modalities() {
    let a = [1.9, 0.0, 0.0, 0.0, 0.0, 0.0, 0.4, -0.6];
    let mut b = a;
    b.swap(0, 2);
    assert_eq!(index(&a), index(&b));
    let mut c = a;
    c[3] = -2.0;
    c[7] = -1.8;
    assert_eq!(index(&a), index(&c));
}

#[test]
fn likelihood_axis_uses_last_coordinate_on_ties() {
    let qs = &bank().questions;
    for (id, axis) in [("envelope", 2), ("double-take", 5)] {
        let q = qs.iter().find(|q| q.id == id).unwrap();
        assert_eq!(q.axis(), axis);
    }
}
