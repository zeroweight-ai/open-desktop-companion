//! Live speech motion. Audio and poses travel as JSON lines over private stdio.
mod audio;
mod model;
mod npz;

use audio::Resampler;
use base64::{engine::general_purpose::STANDARD, Engine};
use model::{Frame, Models, Noise, Stream, BLENDSHAPES, NEUTRAL};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, Write},
    path::PathBuf,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

const LIBRARY: &str = if cfg!(windows) {
    "onnxruntime.dll"
} else if cfg!(target_os = "macos") {
    "libonnxruntime.dylib"
} else {
    "libonnxruntime.so"
};

#[derive(Deserialize)]
struct Message {
    id: Value,
    #[serde(default)]
    stop: bool,
    #[serde(default)]
    pcm: String,
    #[serde(default)]
    rate: usize,
    #[serde(default)]
    preview: bool,
    #[serde(default)]
    end: bool,
    #[serde(default)]
    style: String,
}

struct Reply {
    id: Value,
    style: String,
    rate: usize,
    resampler: Resampler,
    stream: Stream,
}

fn emit(value: Value) -> io::Result<()> {
    let mut out = io::stdout().lock();
    writeln!(out, "{value}")?;
    out.flush()
}

fn rows(frames: &[Frame]) -> Result<Vec<&[f32]>> {
    if frames.iter().flatten().any(|value| !value.is_finite()) {
        return Err("motion is not a number".into());
    }
    Ok(frames.iter().map(|frame| &frame[..]).collect())
}

fn handle(
    models: &mut Models,
    reply: &mut Option<Reply>,
    noise: &dyn Fn() -> Noise,
    line: &str,
) -> Result<()> {
    let msg: Message = serde_json::from_str(line)?;
    if msg.stop {
        if reply.as_ref().is_some_and(|r| r.id == msg.id) {
            *reply = None;
        }
        return Ok(());
    }
    if msg.rate == 0 {
        return Err("no sample rate".into());
    }
    if reply.as_ref().is_none_or(|r| r.id != msg.id) {
        *reply = Some(Reply {
            id: msg.id.clone(),
            stream: Stream::new(models, models.style(&msg.style)?, noise()),
            style: msg.style.clone(),
            rate: msg.rate,
            resampler: Resampler::new(msg.rate),
        });
    }
    let mut current = reply.take().unwrap();
    if current.style != msg.style {
        current.stream.set_style(models.style(&msg.style)?);
        current.style = msg.style;
    }
    if current.rate != msg.rate {
        current.resampler = Resampler::new(msg.rate);
        current.rate = msg.rate;
    }
    // Chunks start at exact 40 ms boundaries. Only the last can be short.
    let samples = npz::floats(&STANDARD.decode(msg.pcm)?);
    let mut samples = current.resampler.run(&samples);
    if msg.end {
        samples.resize(samples.len().div_ceil(640) * 640, 0.0);
    }
    let start = current.stream.sent;
    let mut frames = current.stream.push(models, &samples)?;
    let mut count = frames.len();
    if msg.end {
        frames.extend(current.stream.finish(models)?);
        count = frames.len();
    } else {
        // Frames shown early, as if the speech stopped here. Real ones follow.
        if msg.preview {
            frames.extend(current.stream.clone().finish(models)?);
        }
        *reply = Some(current);
    }
    emit(json!({
        "kind": "frames", "id": msg.id, "start": start, "count": count, "frames": rows(&frames)?,
    }))?;
    Ok(())
}

fn run() -> Result<()> {
    let folder = std::env::current_exe()?.parent().map(PathBuf::from);
    let folder = folder.ok_or("no program folder")?;
    ort::init_from(folder.join(LIBRARY))?
        .with_telemetry(false)
        .commit();
    let mut models = Models::load(&folder.join("../checkpoints"))?;
    // Repeats a list of numbers instead of random noise, to compare results.
    let recorded = match std::env::var_os("ZW_MOTION_NOISE") {
        Some(file) => Some(Arc::new(npz::floats(&std::fs::read(file)?))),
        None => None,
    };
    let noise = || match &recorded {
        Some(values) => Noise::Recorded(values.clone(), 0),
        None => Noise::Random(
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_or(0, |time| time.as_nanos() as u64),
        ),
    };
    // The first run is slow, so get it over with before anyone speaks.
    let mut warm = Stream::new(&models, models.style("neutral")?, noise());
    warm.push(&mut models, &[0.0; 16000])?;
    warm.finish(&mut models)?;
    let cpu = [["CPUExecutionProvider"]; 2];
    emit(json!({
        "kind": "ready", "providers": cpu, "names": &BLENDSHAPES[..], "neutral": NEUTRAL,
    }))?;
    let mut reply = None;
    for line in io::stdin().lock().lines() {
        if handle(&mut models, &mut reply, &noise, &line?).is_err() {
            reply = None;
            emit(json!({ "kind": "error" }))?;
        }
    }
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
