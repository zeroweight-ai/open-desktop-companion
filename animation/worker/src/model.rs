//! Speech to face motion: an audio encoder feeding a block-wise motion generator.
//! Frame k covers the audio from k / 25 to (k + 1) / 25 seconds.
use crate::{npz, Result};
use ndarray::{s, Array, Array2, Array3, Array4, ArrayD, Axis, Ix4};
use ort::{
    session::{builder::GraphOptimizationLevel, Session, SessionInputValue},
    value::Tensor,
};
use serde::Deserialize;
use std::{borrow::Cow, collections::VecDeque, fs, path::Path};

/// 52 blendshapes, the head's rotation as a quaternion, and its position.
pub const FRAME: usize = 59;
pub type Frame = [f32; FRAME];
/// The head's rest pose. Generated motion is relative to it.
pub const NEUTRAL: [f32; 7] = [
    -0.034138, 0.000701, 0.004809, 0.999405, 0.178339, -1.312208, -29.769993,
];
/// The order MediaPipe reports them in.
pub const BLENDSHAPES: [&str; 52] = [
    "_neutral", "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft",
    "browOuterUpRight", "cheekPuff", "cheekSquintLeft", "cheekSquintRight", "eyeBlinkLeft",
    "eyeBlinkRight", "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight",
    "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight", "eyeSquintLeft",
    "eyeSquintRight", "eyeWideLeft", "eyeWideRight", "jawForward", "jawLeft", "jawOpen",
    "jawRight", "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft",
    "mouthFrownRight", "mouthFunnel", "mouthLeft", "mouthLowerDownLeft", "mouthLowerDownRight",
    "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthRight", "mouthRollLower",
    "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper", "mouthSmileLeft", "mouthSmileRight",
    "mouthStretchLeft", "mouthStretchRight", "mouthUpperUpLeft", "mouthUpperUpRight",
    "noseSneerLeft", "noseSneerRight",
];
/// What the model predicts, in its own order, followed by the rotation and the
/// sideways and vertical position. Everything else stays at rest.
const PREDICTED: [&str; 31] = [
    "eyeBlinkLeft", "eyeBlinkRight", "eyeWideLeft", "eyeWideRight",
    "eyeLookDownLeft", "eyeLookDownRight", "eyeLookInLeft", "eyeLookInRight",
    "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight",
    "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight",
    "jawOpen", "mouthClose", "mouthFunnel", "mouthPucker",
    "mouthLowerDownLeft", "mouthLowerDownRight", "mouthUpperUpLeft", "mouthUpperUpRight",
    "mouthSmileLeft", "mouthSmileRight", "mouthStretchLeft", "mouthStretchRight",
    "mouthPressLeft", "mouthPressRight",
];

#[derive(Deserialize)]
struct Meta {
    fps: usize,
    audio_encoder: AudioMeta,
    motion_generator: MotionMeta,
}
#[derive(Deserialize)]
struct AudioMeta {
    file: String,
    frame_samples: usize,
    lookahead: usize,
    out_dim: usize,
    state_shapes: Vec<Vec<usize>>,
}
#[derive(Deserialize)]
struct MotionMeta {
    file: String,
    block_size: usize,
    n_future: usize,
    cfg_scale: f32,
    steps: usize,
    use_r_embed: bool,
    n_layers: usize,
    n_heads: usize,
    d_head: usize,
    d_exp: usize,
    audio_dim: usize,
    d_style: usize,
    max_cache_length: usize,
    context_timestep: f32,
    layout: String,
    latent_mean: Vec<f32>,
    latent_std: Vec<f32>,
}

pub struct Models {
    audio: Session,
    motion: Session,
    meta: Meta,
    styles: npz::Arrays,
    channels: Vec<usize>,
}

type Inputs = Vec<(Cow<'static, str>, SessionInputValue<'static>)>;

fn tensor<D: ndarray::Dimension + 'static>(
    array: Array<f32, D>,
) -> Result<SessionInputValue<'static>> {
    let shape = array.shape().to_vec();
    // Raw data must be in order, and slicing an array can leave gaps.
    let data: Vec<f32> = array.iter().copied().collect();
    if data.is_empty() {
        // The first block has no past yet. Only an allocator makes empty tensors.
        let empty = Tensor::<f32>::new(&ort::memory::Allocator::default(), shape)?;
        return Ok(empty.into());
    }
    Ok(Tensor::from_array((shape, data))?.into())
}

fn session(path: &Path) -> Result<Session> {
    Ok(Session::builder()?
        .with_optimization_level(GraphOptimizationLevel::Level3)?
        .with_intra_threads(2)?
        .with_inter_threads(1)?
        .with_parallel_execution(false)?
        .commit_from_file(path)?)
}

impl Models {
    pub fn load(folder: &Path) -> Result<Self> {
        let meta: Meta = serde_json::from_slice(&fs::read(folder.join("model.json"))?)?;
        let motion = &meta.motion_generator;
        if meta.fps != 25
            || motion.layout != "live2d"
            || motion.d_exp != PREDICTED.len() + 6
            || motion.cfg_scale != 0.0
            || !motion.use_r_embed
        {
            return Err("unexpected motion model".into());
        }
        let mut channels: Vec<usize> = PREDICTED
            .iter()
            .map(|name| BLENDSHAPES.iter().position(|n| n == name).unwrap())
            .collect();
        channels.extend(52..58);
        Ok(Self {
            audio: session(&folder.join(&meta.audio_encoder.file))?,
            motion: session(&folder.join(&motion.file))?,
            styles: npz::read(&fs::read(folder.join("styles.npz"))?)?,
            meta,
            channels,
        })
    }

    pub fn style(&self, name: &str) -> Result<Array3<f32>> {
        let style = self
            .styles
            .get(&format!("style/{name}"))
            .ok_or("unknown style")?;
        let size = self.meta.motion_generator.d_style;
        Ok(Array3::from_shape_vec((1, 1, size), style.clone())?)
    }

    fn encode(&mut self, samples: &[f32], state: &mut [ArrayD<f32>]) -> Result<Array2<f32>> {
        let audio = Array2::from_shape_vec((1, samples.len()), samples.to_vec())?;
        let mut inputs: Inputs = vec![("audio".into(), tensor(audio)?)];
        for (i, value) in state.iter().enumerate() {
            inputs.push((format!("state_{i}").into(), tensor(value.clone())?));
        }
        let outputs = self.audio.run(inputs)?;
        for (i, value) in state.iter_mut().enumerate() {
            *value = outputs[i + 1].try_extract_array::<f32>()?.to_owned();
        }
        let features = outputs[0].try_extract_array::<f32>()?;
        Ok(features.index_axis(Axis(0), 0).to_owned().into_dimensionality()?)
    }

    /// One pass over a block. Returns the change to apply and the new past.
    fn denoise(
        &mut self,
        stream: &Stream,
        audio: &Array3<f32>,
        noise: &Array3<f32>,
        time: f32,
        until: f32,
    ) -> Result<(Array3<f32>, Vec<Array4<f32>>)> {
        let meta = &self.meta.motion_generator;
        let frames = noise.shape()[1];
        // Each frame is two tokens: its audio and its motion.
        let tokens = 2 * frames;
        let empty = Array4::zeros((1, meta.n_heads, 0, meta.d_head));
        let past = |i: usize| stream.past.get(i).unwrap_or(&empty);
        let seen = past(0).shape()[2];
        let half = meta.d_head / 2;
        let angle = |(row, i): (usize, usize)| {
            let speed = (-(10_000f32.ln()) * i as f32 * 2.0 / meta.d_head as f32).exp();
            (row + stream.position) as f32 * speed
        };
        let mask = |ahead: bool| {
            Array2::from_shape_fn((tokens, seen + tokens), |(row, col)| {
                if col < seen {
                    return 0.0;
                }
                let col = col - seen;
                let (from, to) = (row / 2 / meta.block_size, col / 2 / meta.block_size);
                let sees = to <= from || (ahead && to == from + 1 && col % 2 == 0);
                if sees {
                    0.0
                } else {
                    f32::NEG_INFINITY
                }
            })
        };
        let mut inputs: Inputs = vec![
            ("noise".into(), tensor(noise.clone())?),
            ("audio".into(), tensor(audio.clone())?),
            ("use_null_audio".into(), tensor(ndarray::arr1(&[0f32]))?),
            ("timestep".into(), tensor(Array2::from_elem((1, frames), time))?),
            ("r_timestep".into(), tensor(Array2::from_elem((1, frames), until))?),
            ("style".into(), tensor(stream.style.clone())?),
            (
                "rope_cos".into(),
                tensor(Array2::from_shape_fn((tokens, half), |at| angle(at).cos()))?,
            ),
            (
                "rope_sin".into(),
                tensor(Array2::from_shape_fn((tokens, half), |at| angle(at).sin()))?,
            ),
            ("bias_first".into(), tensor(mask(true))?),
            ("bias_rest".into(), tensor(mask(false))?),
        ];
        for layer in 0..meta.n_layers {
            for (k, kind) in ["key", "value"].iter().enumerate() {
                inputs.push((
                    format!("past_{kind}_{layer}").into(),
                    tensor(past(2 * layer + k).clone())?,
                ));
            }
        }
        let layers = 2 * meta.n_layers;
        let outputs = self.motion.run(inputs)?;
        let flow = outputs[0].try_extract_array::<f32>()?.to_owned();
        let past = (1..=layers)
            .map(|i| {
                let value = outputs[i].try_extract_array::<f32>()?;
                Ok(value.into_dimensionality::<Ix4>()?.to_owned())
            })
            .collect::<Result<_>>()?;
        Ok((flow.into_dimensionality()?, past))
    }
}

/// Random numbers with a normal distribution, from the Box-Muller transform.
/// A recorded list can replace them, to compare results.
#[derive(Clone)]
pub enum Noise {
    Random(u64),
    Recorded(std::sync::Arc<Vec<f32>>, usize),
}

impl Noise {
    fn uniform(state: &mut u64) -> f64 {
        *state = state.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = *state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn next(&mut self) -> f32 {
        match self {
            Self::Random(state) => {
                let radius = (-2.0 * (1.0 - Self::uniform(state)).ln()).sqrt();
                (radius * (2.0 * std::f64::consts::PI * Self::uniform(state)).cos()) as f32
            }
            Self::Recorded(values, at) => {
                *at += 1;
                values[(*at - 1) % values.len()]
            }
        }
    }
}

/// One spoken reply. Cloning it gives a copy that can run ahead for previews.
#[derive(Clone)]
pub struct Stream {
    // Hearing
    samples: Vec<f32>,
    state: Vec<ArrayD<f32>>,
    skip: usize,
    // Moving
    features: Vec<Vec<f32>>,
    past: Vec<Array4<f32>>,
    position: usize,
    style: Array3<f32>,
    ramp: VecDeque<Array3<f32>>,
    noise: Noise,
    pub sent: usize,
}

impl Stream {
    pub fn new(models: &Models, style: Array3<f32>, noise: Noise) -> Self {
        let audio = &models.meta.audio_encoder;
        Self {
            samples: Vec::new(),
            state: audio
                .state_shapes
                .iter()
                .map(|shape| ArrayD::zeros(shape.clone()))
                .collect(),
            skip: audio.lookahead,
            features: Vec::new(),
            past: Vec::new(),
            position: 0,
            style,
            ramp: VecDeque::new(),
            noise,
            sent: 0,
        }
    }

    /// Blends into a new feeling over the next blocks.
    pub fn set_style(&mut self, target: Array3<f32>) {
        let change = &target - &self.style;
        self.ramp = [1.0 / 3.0, 2.0 / 3.0]
            .map(|part: f32| &self.style + &change * part)
            .into();
        self.ramp.push_back(target);
    }

    pub fn push(&mut self, models: &mut Models, samples: &[f32]) -> Result<Vec<Frame>> {
        self.samples.extend_from_slice(samples);
        let frame = models.meta.audio_encoder.frame_samples;
        let ready = self.samples.len() / frame * frame;
        if ready > 0 {
            let ready: Vec<f32> = self.samples.drain(..ready).collect();
            self.hear(models, &ready)?;
        }
        self.blocks(models)
    }

    /// Ends the reply. The missing future is treated as silence.
    pub fn finish(mut self, models: &mut Models) -> Result<Vec<Frame>> {
        let audio = &models.meta.audio_encoder;
        let silence = vec![0.0; audio.lookahead * audio.frame_samples];
        if !silence.is_empty() {
            self.hear(models, &silence)?;
        }
        let mut frames = self.blocks(models)?;
        let left = self.features.len();
        if left > 0 {
            let meta = &models.meta.motion_generator;
            let padded = left.div_ceil(meta.block_size) * meta.block_size + meta.n_future;
            let last = self.features[left - 1].clone();
            self.features.resize(padded, last);
            let wanted = frames.len() + left;
            frames.extend(self.blocks(models)?);
            frames.truncate(wanted);
        }
        Ok(frames)
    }

    fn hear(&mut self, models: &mut Models, samples: &[f32]) -> Result<()> {
        let features = models.encode(samples, &mut self.state)?;
        let skipped = self.skip.min(features.nrows());
        self.skip -= skipped;
        debug_assert_eq!(features.ncols(), models.meta.audio_encoder.out_dim);
        self.features
            .extend(features.outer_iter().skip(skipped).map(|row| row.to_vec()));
        Ok(())
    }

    fn blocks(&mut self, models: &mut Models) -> Result<Vec<Frame>> {
        let meta = &models.meta.motion_generator;
        let (block, need) = (meta.block_size, meta.block_size + meta.n_future);
        let mut frames = Vec::new();
        while self.features.len() >= need {
            let motion = self.block(models, need)?;
            self.features.drain(..block);
            let meta = &models.meta.motion_generator;
            for row in motion.slice(s![0, ..block, ..]).outer_iter() {
                let mut latent = [0.0; FRAME];
                for (i, value) in row.iter().enumerate() {
                    latent[models.channels[i]] = value * meta.latent_std[i] + meta.latent_mean[i];
                }
                frames.push(render(&latent));
            }
        }
        self.sent += frames.len();
        Ok(frames)
    }

    fn block(&mut self, models: &mut Models, length: usize) -> Result<Array3<f32>> {
        if let Some(style) = self.ramp.pop_front() {
            self.style = style;
        }
        let meta = &models.meta.motion_generator;
        let (steps, context, block) = (meta.steps, meta.context_timestep, meta.block_size);
        let (future, longest) = (meta.n_future, meta.max_cache_length);
        let audio = Array3::from_shape_vec(
            (1, length, meta.audio_dim),
            self.features[..length].concat(),
        )?;
        let noise = &mut self.noise;
        let mut motion = Array3::from_shape_simple_fn((1, length, meta.d_exp), || noise.next());
        let mut time = 0f32;
        for step in 1..=steps {
            let until = step as f32 / steps as f32;
            let (flow, _) = models.denoise(self, &audio, &motion, time, until)?;
            motion.scaled_add(until - time, &flow);
            time = until;
        }
        // Run once more on the result, to remember it for the next blocks.
        let (_, past) = models.denoise(self, &audio, &motion, context, 1.0)?;
        let end = past[0].shape()[2] - 2 * future;
        let start = end.saturating_sub(longest);
        self.past = past
            .iter()
            .map(|value| value.slice(s![.., .., start..end, ..]).to_owned())
            .collect();
        self.position += 2 * block;
        Ok(motion)
    }
}

/// Turns the head relative to its rest pose and keeps blendshapes in range.
fn render(latent: &Frame) -> Frame {
    let mut out = *latent;
    for value in &mut out[..52] {
        *value = value.clamp(0.0, 1.0);
    }
    let unit = |q: [f32; 4]| {
        let q = q.map(f64::from);
        let norm = q.iter().map(|v| v * v).sum::<f64>().sqrt();
        if norm > 1e-6 {
            q.map(|v| v / norm)
        } else {
            [0.0, 0.0, 0.0, 1.0]
        }
    };
    let [ax, ay, az, aw] = unit([NEUTRAL[0], NEUTRAL[1], NEUTRAL[2], NEUTRAL[3]]);
    let [bx, by, bz, bw] = unit([latent[52], latent[53], latent[54], latent[55]]);
    out[52] = (aw * bx + ax * bw + ay * bz - az * by) as f32;
    out[53] = (aw * by - ax * bz + ay * bw + az * bx) as f32;
    out[54] = (aw * bz + ax * by - ay * bx + az * bw) as f32;
    out[55] = (aw * bw - ax * bx - ay * by - az * bz) as f32;
    for i in 0..3 {
        out[56 + i] = latent[56 + i] + NEUTRAL[4 + i];
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_resting_face_keeps_the_neutral_pose() {
        let mut latent = [0.0; FRAME];
        latent[0] = 2.0;
        latent[55] = 1.0;
        let out = render(&latent);
        assert_eq!(out[0], 1.0);
        for i in 0..7 {
            assert!((out[52 + i] - NEUTRAL[i]).abs() < 1e-5);
        }
    }

    #[test]
    fn noise_is_normal_and_copies_repeat_it() {
        let mut noise = Noise::Random(7);
        let mut copy = noise.clone();
        let values: Vec<f32> = (0..20000).map(|_| noise.next()).collect();
        let mean = values.iter().sum::<f32>() / 20000.0;
        let spread = values.iter().map(|v| (v - mean).powi(2)).sum::<f32>() / 20000.0;
        assert!(mean.abs() < 0.03 && (spread - 1.0).abs() < 0.05);
        assert!(values.iter().all(|v| *v == copy.next()));
    }
}
