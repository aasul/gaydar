use gaydar::{D, MAX_QUESTIONS, MIN_RESULT, POINTS, Reply, Rng, Session, Stop, Theta, bank};
use std::collections::BTreeMap;
use std::env;
use std::io::{self, Write};
use std::time::SystemTime;

const HELP: &str = "usage: gaydar [--seed N] [--points N]
       gaydar --simulate PROFILE [--runs N] [--seed N] [--points N]
       gaydar --profiles | --help | --version

Questionnaire commands: displayed answer number, s (skip), u (unsure),
stats, end (available after four model answers), q (quit).";

fn profiles() -> BTreeMap<String, Theta> {
    serde_json::from_str(include_str!("../model/profiles.json"))
        .expect("embedded synthetic profiles")
}

fn main() {
    if let Err(err) = run() {
        eprintln!("gaydar: {err}");
        std::process::exit(2);
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    let mut seed = None;
    let mut points = POINTS;
    let mut simulate = None;
    let mut runs = None;
    let mut args = env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--help" | "-h" => {
                println!("{HELP}");
                return Ok(());
            }
            "--version" => {
                println!("gaydar {}", env!("CARGO_PKG_VERSION"));
                return Ok(());
            }
            "--profiles" => {
                for name in profiles().keys() {
                    println!("{name}");
                }
                return Ok(());
            }
            "--seed" => seed = Some(args.next().ok_or("--seed needs a number")?.parse()?),
            "--points" => points = args.next().ok_or("--points needs a number")?.parse()?,
            "--runs" => runs = Some(args.next().ok_or("--runs needs a number")?.parse::<usize>()?),
            "--simulate" => simulate = Some(args.next().ok_or("--simulate needs a profile name")?),
            _ => return Err(format!("unknown option {arg}; see --help").into()),
        }
    }
    if !(256..=32768).contains(&points) {
        return Err("--points must be in 256..=32768".into());
    }
    if let Some(name) = simulate {
        let profiles = profiles();
        let theta = profiles
            .get(&name)
            .ok_or("unknown profile; see --profiles")?;
        let runs = runs.unwrap_or(32);
        if !(1..=10_000).contains(&runs) {
            return Err("--runs must be in 1..=10000".into());
        }
        simulation(&name, theta, seed.unwrap_or(1), points, runs)?;
    } else {
        if runs.is_some() {
            return Err("--runs requires --simulate".into());
        }
        let seed = seed.unwrap_or_else(|| {
            SystemTime::UNIX_EPOCH
                .elapsed()
                .unwrap_or_default()
                .as_nanos() as u64
        });
        questionnaire(seed, points)?;
    }
    Ok(())
}

fn questionnaire(seed: u64, points: usize) -> io::Result<()> {
    let mut session = Session::new(seed, points);
    println!(
        "gaydar / an adaptive questionnaire about attraction
\
              Answer for yourself. The output is a playful index. Answers stay in this process.\n\
              Enter a number or use s (skip), u (unsure), stats, end or q (quit)."
    );
    let mut input = String::new();
    while let Some(id) = session.question() {
        let q = &bank().questions[id];
        println!(
            "\n{:02}/{:02} {}",
            session.history().len() + 1,
            MAX_QUESTIONS,
            q.prompt
        );
        if !q.detail.is_empty() {
            println!("{}", q.detail);
        }
        for (i, &a) in session.order().iter().enumerate() {
            println!("  {}  {}", i + 1, q.options[a]);
        }
        loop {
            print!("> ");
            io::stdout().flush()?;
            input.clear();
            if io::stdin().read_line(&mut input)? == 0 {
                return Ok(());
            }
            let reply = match input.trim() {
                "q" | "quit" => return Ok(()),
                "s" | "skip" => Reply::Skip,
                "u" | "unsure" => Reply::Unsure,
                "end" => match session.finish() {
                    Ok(()) => break,
                    Err(e) => {
                        println!("{e}");
                        continue;
                    }
                },
                "stats" => {
                    println!(
                        "{} model answers · {:.3} bits · {:.0} effective points",
                        session.answered(),
                        session.entropy(),
                        session.ess()
                    );
                    continue;
                }
                text => match text
                    .parse::<usize>()
                    .ok()
                    .and_then(|i| i.checked_sub(1))
                    .and_then(|i| session.order().get(i))
                {
                    Some(&a) => Reply::Answer(a),
                    None => {
                        println!("use a displayed number, s, u, stats, end or q");
                        continue;
                    }
                },
            };
            session.update(id, reply).expect("validated reply");
            break;
        }
    }
    let end = session.snapshot();
    if let Some(s) = end.index {
        println!(
            "\nRADAR INDEX   {:.0}/100     90% model interval [{:.0}, {:.0}]",
            s.mean, s.low, s.high
        );
        println!(
            "A made-up index of the strongest attraction signal in your answers, not an orientation label."
        );
        for (label, m) in bank().dimensions.iter().zip(end.dimensions) {
            println!(
                "  {label:<28} {:+.2}    [{:+.2}, {:+.2}]",
                m.mean, m.low, m.high
            );
        }
        println!(
            "\n{:?} · {} model answers · ESS {:.0}/{}",
            end.stop.unwrap(),
            end.answered,
            end.ess,
            end.points
        );
    } else {
        println!("\nNeed at least {MIN_RESULT} model answers for a result. Session ended.");
    }
    Ok(())
}

fn simulation(
    name: &str,
    theta: &Theta,
    seed: u64,
    points: usize,
    runs: usize,
) -> Result<(), serde_json::Error> {
    let mut rmse = [0.0; D];
    let mut coverage = [0; D];
    let mut stops = [0; 4];
    let (mut mean_index, mut mean_ess, mut mean_length) = (0.0, 0.0, 0.0);
    for i in 0..runs {
        let seed = seed.wrapping_add(i as u64);
        let mut rng = Rng::new(seed ^ 0x510e527f);
        let mut session = Session::new(seed, points);
        while let Some(id) = session.question() {
            let q = &bank().questions[id];
            let mut u = rng.unit();
            let a = q.probs(theta)[..q.options.len()]
                .iter()
                .position(|p| {
                    u -= p;
                    u <= 0.0
                })
                .unwrap_or(q.options.len() - 1);
            session.update(id, Reply::Answer(a)).unwrap();
        }
        let snap = session.snapshot();
        stops[match snap.stop.unwrap() {
            Stop::Converged => 0,
            Stop::Budget => 1,
            Stop::Pool => 2,
            Stop::Manual => 3,
        }] += 1;
        mean_index += snap.index.unwrap().mean;
        mean_ess += snap.ess;
        mean_length += snap.history.len() as f64;
        for (i, m) in snap.dimensions.iter().enumerate() {
            rmse[i] += (m.mean - theta[i]).powi(2);
            coverage[i] += usize::from((m.low..=m.high).contains(&theta[i]));
        }
    }
    let n = runs as f64;
    println!(
        "{}",
        serde_json::to_string_pretty(&serde_json::json!({
            "profile": name, "seed": seed, "runs": runs, "points": points, "theta": theta,
            "dimensions": bank().dimensions,
            "mean_prompt_count": mean_length / n, "mean_index": mean_index / n, "mean_ess": mean_ess / n,
            "stop_counts": {"converged": stops[0], "budget": stops[1], "pool": stops[2], "manual": stops[3]},
            "rmse": rmse.map(|x| (x / n).sqrt()), "model_interval_coverage": coverage.map(|c| c as f64 / n),
        }))?
    );
    Ok(())
}
