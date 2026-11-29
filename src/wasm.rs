use crate::{Reply, Session, bank};
use serde::Serialize;
use std::cell::RefCell;

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn write(value: impl Serialize) -> u32 {
    OUTPUT.with_borrow_mut(|out| {
        out.clear();
        serde_json::to_writer(&mut *out, &value).unwrap();
        out.len() as u32
    })
}

// no host imports or string allocation across the boundary. read the buffer before the next call
#[unsafe(no_mangle)]
pub extern "C" fn output_ptr() -> *const u8 {
    OUTPUT.with_borrow(Vec::as_ptr)
}

#[unsafe(no_mangle)]
pub extern "C" fn item_bank() -> u32 {
    #[derive(Serialize)]
    struct Item<'a> {
        id: &'a str,
        prompt: &'a str,
        detail: &'a str,
        options: &'a [String],
        kind: &'static str,
    }
    let bank = bank();
    let questions: Vec<_> = bank
        .questions
        .iter()
        .map(|q| Item {
            id: &q.id,
            prompt: &q.prompt,
            detail: &q.detail,
            options: &q.options,
            kind: match &q.model {
                crate::model::Model::Graded { .. } => "graded",
                crate::model::Model::Nominal { .. } => "nominal",
                crate::model::Model::Aside => "aside",
            },
        })
        .collect();
    write(serde_json::json!({
        "version": bank.version,
        "dimensions": bank.dimensions,
        "questions": questions
    }))
}

#[unsafe(no_mangle)]
pub extern "C" fn reset(seed: u32, n: u32) -> u32 {
    SESSION.with_borrow_mut(|slot| {
        // drop the previous session before allocating its replacement
        *slot = None;
        let session = Session::new(u64::from(seed), n as usize);
        let len = write(session.snapshot());
        *slot = Some(session);
        len
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn answer(id: u32, value: i32) -> u32 {
    SESSION.with_borrow_mut(|slot| {
        let Some(s) = slot else {
            return write(serde_json::json!({"error": "no session"}));
        };
        let reply = match value {
            -1 => Reply::Skip,
            -2 => Reply::Unsure,
            0.. => Reply::Answer(value as usize),
            _ => return write(serde_json::json!({"error": "invalid reply"})),
        };
        match s.update(id as usize, reply) {
            Ok(()) => write(s.snapshot()),
            Err(err) => write(serde_json::json!({"error": err})),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn finish() -> u32 {
    SESSION.with_borrow_mut(|slot| {
        let Some(s) = slot else {
            return write(serde_json::json!({"error": "no session"}));
        };
        match s.finish() {
            Ok(()) => write(s.snapshot()),
            Err(err) => write(serde_json::json!({"error": err})),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn likelihood(id: u32) -> u32 {
    SESSION.with_borrow(|slot| write(slot.as_ref().and_then(|s| s.likelihood(id as usize))))
}
