//! Streaming equivalents of the controller's six bands and musical cues.
//! Analyze overlapping 20 ms power windows on each 10 ms USB period.
use super::{Meter, V};
use std::f64::consts::{PI, SQRT_2};

pub(super) const RATE: usize = 48000;
const MS: u64 = 10;
pub(super) const BLOCK: usize = RATE / 1000 * MS as usize;

struct Filter {
    b: f64,
    mid: f64,
    a1: f64,
    a2: f64,
    z: [f64; 2],
}

impl Filter {
    // Second-order Butterworth, transposed direct form II.
    fn new(hz: f64, high_pass: bool) -> Self {
        let k = (PI * hz / RATE as f64).tan();
        let norm = 1. / (1. + SQRT_2 * k + k * k);
        let b = if high_pass { norm } else { k * k * norm };
        Self {
            b,
            mid: if high_pass { -2. * b } else { 2. * b },
            a1: 2. * (k * k - 1.) * norm,
            a2: (1. - SQRT_2 * k + k * k) * norm,
            z: [0.; 2],
        }
    }
    fn apply(&mut self, x: f64) -> f64 {
        let y = x * self.b + self.z[0];
        self.z = [
            x * self.mid - self.a1 * y + self.z[1],
            x * self.b - self.a2 * y,
        ];
        y
    }
}

struct Bank([(Filter, Filter); 6]);
impl Default for Bank {
    fn default() -> Self {
        let hz = [25., 65., 185., 500., 2000., 5500., 16000.];
        Self(std::array::from_fn(|i| {
            (Filter::new(hz[i], true), Filter::new(hz[i + 1], false))
        }))
    }
}

#[derive(Default)]
pub(super) struct Analyzer {
    bank: Bank,
    previous_power: [f64; 6],
    recent: [f32; 6],
    prev: [f32; 6],
    envelope: [f32; 14],
    out: [f32; 14],
    quiet: u64,
    last_hit: u64,
    intervals: [u64; 4],
    fast: f32,
    slow: f32,
    build: f32,
    peak: f32,
    last_peak: f32,
    rising: u32,
    window: u64,
    armed: u64,
}

fn follow(old: f32, target: f32, ms: f32) -> f32 {
    target + (old - target) * (-(MS as f32) / ms.max(0.1)).exp()
}

impl Analyzer {
    pub(super) fn sample(&mut self, pcm: &[u8], t: u64, settings: &V) -> Meter {
        let setting = |name: &str, default: f32, max: f32| {
            settings[name]
                .as_f64()
                .map_or(default, |n| (n as f32).clamp(0., max))
        };
        let gain = setting("sensitivity", 1., 4.);
        let attack = setting("attack", 15., 500.);
        let decay = setting("decay", 210., 3000.);
        let smoothing = setting("smoothing", 35., 500.);
        let mut power = [0.; 6];
        for bytes in pcm.chunks_exact(2) {
            let x = i16::from_le_bytes([bytes[0], bytes[1]]) as f64 / 32768.;
            for ((hp, lp), sum) in self.bank.0.iter_mut().zip(&mut power) {
                let v = lp.apply(hp.apply(x));
                *sum += v * v;
            }
        }
        // Compress the useful room-mic range, suppress the idle noise floor.
        let level = |mean: f64| {
            let db = 10. * mean.max(1e-10).log10() as f32;
            ((db + 62.) * gain / 46.).max(0.)
        };
        let raw_levels = std::array::from_fn(|i| {
            level((power[i] + self.previous_power[i]) / (2 * BLOCK) as f64)
        });
        self.previous_power = power;
        // Reserve headroom above -30 dBFS at unity gain. Detect transients
        // before compression so a loud sustained bass line cannot hide kicks.
        let bands = raw_levels.map(|x| {
            if x <= 0.7 {
                x
            } else {
                1. - 0.3 * (-(x - 0.7) / 0.3).exp()
            }
        });
        let [sub, bass, low_mid, mid, presence, high] = bands;
        let low = sub.max(bass);
        let rise = |i: usize| {
            let onset = level(power[i] / BLOCK as f64);
            (onset.max(raw_levels[i]) - self.prev[i] - 0.035).max(0.)
        };
        let kick = (1.8 * rise(0).max(rise(1)) - 0.35 * rise(5)).clamp(0., 1.);
        let snare = (1.6 * (rise(4) * rise(2).max(rise(3))).sqrt()).min(1.);
        let hat = (1.8 * rise(5) - 0.6 * rise(3)).clamp(0., 1.);
        let vocal =
            (0.7 * mid + 0.3 * presence + 0.2 * low_mid - 0.3 * high - 0.2 * low).clamp(0., 1.);
        let energy = (bands.iter().map(|n| n * n).sum::<f32>() / 6.).sqrt();
        self.prev = self.recent;
        self.recent = raw_levels;
        // Trigger the wall immediately. Only publish BPM after four consistent intervals.
        let elapsed = t.saturating_sub(self.last_hit);
        if kick > 0.19 && low > 0.16 && elapsed >= 245 {
            self.intervals.rotate_left(1);
            self.intervals[3] = elapsed;
            self.last_hit = t;
        }
        let avg = self.intervals.iter().sum::<u64>() / 4;
        let tempo = if t.saturating_sub(self.last_hit) < 2000
            && (300..=1000).contains(&avg)
            && self.intervals.iter().all(|n| n.abs_diff(avg) <= avg / 8)
        {
            (60000 + avg / 2) / avg
        } else {
            0
        };
        self.quiet = if energy < 0.055 { self.quiet + MS } else { 0 };
        self.fast = follow(self.fast, energy, 300.);
        self.slow = follow(self.slow, energy, 2500.);
        let growth = ((self.fast - self.slow - 0.045) * 5.).clamp(0., 1.);
        self.build = follow(self.build, growth, 950.);
        self.peak = self.peak.max(energy);
        self.window += MS;
        if self.window >= 750 {
            self.rising = if self.peak > self.last_peak + 0.025 {
                self.rising + 1
            } else {
                0
            };
            self.last_peak = self.peak;
            self.peak = 0.;
            self.window = 0;
        }
        if self.rising >= 2 && self.build > 0.38 && growth > 0.1 {
            self.armed = t + 1400
        }
        let drop = t < self.armed && kick > 0.4 && low > 0.48 && energy > self.fast + 0.07;
        if drop || self.quiet > 1400 {
            self.armed = 0;
            self.build = 0.;
            self.fast = energy;
            self.slow = energy;
            self.rising = 0;
        }
        let raw = [
            sub,
            bass,
            low_mid,
            mid,
            presence,
            high,
            energy,
            kick,
            snare,
            hat,
            vocal,
            self.build,
            u8::from(drop) as f32,
            u8::from(self.quiet >= 450) as f32,
        ];
        for (i, target) in raw.into_iter().enumerate() {
            // Percussion and drops need a leading edge on this frame.
            // Keep the user's slower envelope for sustained frequency bands.
            if matches!(i, 7..=9 | 12) {
                self.out[i] = target.max(follow(self.out[i], 0., decay.min(48.)));
                continue;
            }
            let env = &mut self.envelope[i];
            *env = follow(*env, target, if target > *env { attack } else { decay });
            self.out[i] = follow(self.out[i], *env, smoothing);
        }
        let beat = if t.saturating_sub(self.last_hit) < 2000 {
            self.last_hit
        } else {
            0
        };
        Meter::analyzed(t, self.out[0].max(self.out[1]), self.out, tempo, beat)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    fn tone(hz: f64) -> Vec<u8> {
        (0..BLOCK)
            .flat_map(|i| {
                ((1000. * (2. * PI * hz * i as f64 / RATE as f64).sin()) as i16).to_le_bytes()
            })
            .collect()
    }

    #[test]
    fn kicks_survive_a_loud_bass_floor() {
        let loud = |gain: i16| {
            tone(100.)
                .chunks_exact(2)
                .flat_map(|p| (i16::from_le_bytes([p[0], p[1]]) * gain).to_le_bytes())
                .collect::<Vec<_>>()
        };
        let (floor, peak) = (loud(13), loud(31));
        // Quantize onsets to the USB read cadence, including fractional periods.
        for bpm in [120_u64, 145, 160, 175, 185, 200] {
            let mut analyzer = Analyzer::default();
            let mut last = 0;
            for i in 0..700 {
                let t = 10000 + i * MS;
                let phase = (i * MS * bpm) % 60000;
                let m = analyzer.sample(if phase < 80 * bpm { &peak } else { &floor }, t, &V::Null);
                if phase < MS * bpm {
                    last = t;
                }
                if i > 300 {
                    assert_eq!(m.beat_at, last, "missed or extra kick at {bpm} BPM");
                    assert!(m.tempo.abs_diff(bpm) <= 3, "{} vs {bpm}", m.tempo);
                }
            }
        }
    }

    #[test]
    fn percussion_bypasses_slow_level_smoothing() {
        let mut analyzer = Analyzer::default();
        let settings = json!({"attack":300,"smoothing":400,"decay":500});
        let first = analyzer.sample(&tone(100.), 10000, &settings);
        assert_eq!(first.beat_at, 10000);
        assert!(first.bands()["kick"].as_f64().unwrap() > 0.8);
        assert!(first.level < 0.02);
        for i in 1..=18 {
            let m = analyzer.sample(&tone(100.), 10000 + i * MS, &settings);
            if i == 18 {
                assert!(m.bands()["kick"].as_f64().unwrap() < 0.06);
            }
        }
    }

    #[test]
    fn frequencies_transients_and_quiet() {
        let mut analyzer = Analyzer::default();
        let bass = tone(100.);
        let silence = tone(0.);
        let treble = tone(9000.);
        for i in 0..300 {
            let t = 10000 + i * MS;
            let m = analyzer.sample(if i % 50 < 12 { &bass } else { &silence }, t, &V::Null);
            if i == 0 {
                assert!(m.bands()["kick"].as_f64().unwrap() > 0.14);
                assert_eq!(m.beat_at, t);
            }
            if i == 210 {
                assert_eq!(m.tempo, 120);
                assert!(m.level > 0.5)
            }
        }
        for i in 0..300 {
            analyzer.sample(&silence, 13000 + i * MS, &V::Null);
        }
        let quiet = analyzer.sample(&silence, 16000, &V::Null);
        assert_eq!(quiet.tempo, 0);
        assert!(quiet.level < 0.001 && quiet.bands()["silence"].as_f64().unwrap() > 0.99);
        for i in 1..40 {
            analyzer.sample(&treble, 16000 + i * MS, &V::Null);
        }
        let high = analyzer.sample(&treble, 16400, &V::Null);
        assert!(high.level < 0.05 && high.bands()["high"].as_f64().unwrap() > 0.5);
        assert_eq!(
            Analyzer::default()
                .sample(&bass, 20000, &json!({"sensitivity":0}))
                .level,
            0.
        );
    }
}
