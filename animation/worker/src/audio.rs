//! Resampling to the 16 kHz the model listens to, as scipy's resample_poly does.
use std::f64::consts::PI;

pub struct Resampler {
    up: usize,
    down: usize,
    taps: Vec<f64>,
}

fn gcd(a: usize, b: usize) -> usize {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

// Modified Bessel function of the first kind, order 0, for the Kaiser window.
fn bessel(x: f64) -> f64 {
    let (mut sum, mut term, mut k) = (1.0, 1.0, 1.0);
    while term > sum * 1e-17 {
        term *= (x / (2.0 * k)).powi(2);
        sum += term;
        k += 1.0;
    }
    sum
}

impl Resampler {
    pub fn new(rate: usize) -> Self {
        let divisor = gcd(rate, 16000);
        let (up, down) = (16000 / divisor, rate / divisor);
        let widest = up.max(down);
        let half = 10 * widest;
        let mut taps: Vec<f64> = (0..=2 * half)
            .map(|i| {
                let m = i as f64 - half as f64;
                let x = PI * m / widest as f64;
                let sinc = if m == 0.0 { 1.0 } else { x.sin() / x };
                let edge = 1.0 - (m / half as f64).powi(2);
                sinc * bessel(5.0 * edge.max(0.0).sqrt())
            })
            .collect();
        let sum: f64 = taps.iter().sum();
        for tap in &mut taps {
            *tap *= up as f64 / sum;
        }
        Self { up, down, taps }
    }

    pub fn run(&self, input: &[f32]) -> Vec<f32> {
        if self.up == self.down {
            return input.to_vec();
        }
        let half = self.taps.len() / 2;
        let length = (input.len() * self.up).div_ceil(self.down);
        (0..length)
            .map(|i| {
                let center = i * self.down + half;
                // Only the samples the filter reaches: 0 <= center - k * up < taps.
                let first = (center + 1).saturating_sub(self.taps.len()).div_ceil(self.up);
                let last = (center / self.up).min(input.len() - 1);
                (first..=last)
                    .map(|k| input[k] as f64 * self.taps[center - k * self.up])
                    .sum::<f64>() as f32
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_level_and_length() {
        for rate in [8000, 16000, 22050, 24000, 44100, 48000] {
            let out = Resampler::new(rate).run(&vec![0.5; rate / 5]);
            assert_eq!(out.len(), 3200, "{rate}");
            assert!((out[1600] - 0.5).abs() < 1e-3, "{rate}: {}", out[1600]);
        }
        assert!(Resampler::new(24000).run(&[]).is_empty());
    }
}
