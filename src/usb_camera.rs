//! Board-local UVC capture. Only the same binary mask as the phone tracker
//! reaches live receivers. Capture is never restored from a saved room.
use crate::{Api, Shared, V, bad, json, now};
use axum::{Json, extract::State};
use std::{fs, io, path::Path, process::Stdio, time::Duration};
use tokio::{
    io::AsyncReadExt,
    process::Command,
    task::JoinHandle,
    time::{sleep, timeout},
};

const W: usize = 80;
const N: usize = W * 45;

#[derive(Default)]
pub struct Camera {
    task: Option<JoinHandle<()>>,
    state: Option<&'static str>,
}

impl Camera {
    pub fn active(&self) -> bool {
        self.task.is_some()
    }

    pub fn status(&self) -> V {
        if std::env::var("PROMIN_USB_CAMERA").as_deref() == Ok("1") {
            json!(self.state.unwrap_or("off"))
        } else {
            V::Null
        }
    }
}

pub async fn control(State(s): State<Shared>, Json(on): Json<bool>) -> Api {
    let mut live = s.live.lock().await;
    if live.camera.status().is_null() {
        return Err(bad("Board camera unavailable"));
    }
    if let Some(task) = live.camera.task.take() {
        task.abort();
    }
    live.motion = (now(), vec![]);
    live.camera.state = on.then_some("starting");
    if on {
        live.camera.task = Some(tokio::spawn(watch(s.clone())));
    }
    Ok(Json(live.camera.status()))
}

fn device(root: &Path) -> Option<String> {
    // Index 1 on the C920 carries metadata. Skip the board's codec nodes.
    let mut nodes: Vec<_> = fs::read_dir(root)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .collect();
    nodes.sort();
    let path = nodes.into_iter().find(|p| {
        fs::read_link(p.join("device/driver")).is_ok_and(|s| s.ends_with("uvcvideo"))
            && fs::read_to_string(p.join("index")).is_ok_and(|s| s.trim() == "0")
    })?;
    Some(format!("/dev/{}", path.file_name()?.to_str()?))
}

async fn watch(s: Shared) {
    loop {
        let state = if let Some(path) = device(Path::new("/sys/class/video4linux")) {
            let _ = capture(&s, &path).await;
            "retrying"
        } else {
            "waiting"
        };
        {
            let mut live = s.live.lock().await;
            live.camera.state = Some(state);
            live.motion = (now(), vec![]);
        }
        sleep(Duration::from_secs(2)).await;
    }
}

// On the K2B, the C920 accepts 30 Hz but defaults to 66 ms exposures in
// dim rooms. Keep automatic gain/exposure and cap its frame interval only
// while tracking. Unsupported controls leave other cameras unchanged.
#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
mod frame_interval {
    use std::{fs::File, os::fd::AsRawFd};

    // Linux arm64 videodev2.h, struct v4l2_control { __u32 id; __s32 value; }.
    const GET: libc::Ioctl = 0xc008561bu32 as libc::Ioctl;
    const SET: libc::Ioctl = 0xc008561cu32 as libc::Ioctl;
    const EXPOSURE_AUTO_PRIORITY: i32 = 0x009a0903;

    pub struct Fixed(File);

    impl Fixed {
        pub fn request(device: &str) -> Option<Self> {
            let file = File::options().read(true).write(true).open(device).ok()?;
            if control(&file, GET, 0) == Some(1) && control(&file, SET, 0) == Some(0) {
                Some(Self(file))
            } else {
                None
            }
        }
    }

    fn control(file: &File, request: libc::Ioctl, value: i32) -> Option<i32> {
        let mut pair = [EXPOSURE_AUTO_PRIORITY, value];
        // SAFETY: both requests use exactly two 32-bit words. The open file
        // and writable buffer outlive the synchronous ioctl.
        let rc = unsafe { libc::ioctl(file.as_raw_fd(), request, pair.as_mut_ptr()) };
        (rc == 0).then_some(pair[1])
    }

    impl Drop for Fixed {
        fn drop(&mut self) {
            let _ = control(&self.0, SET, 1);
        }
    }
}

async fn capture(s: &Shared, device: &str) -> io::Result<()> {
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    let _interval = frame_interval::Fixed::request(device);
    // The board's custom playback build has avdevice disabled.
    let mut child = Command::new("/usr/bin/ffmpeg")
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-f",
            "v4l2",
            "-framerate",
            "30",
            "-video_size",
            "320x180",
            "-input_format",
            "yuyv422",
            "-i",
            device,
            "-filter_threads",
            "1",
            "-vf",
            "scale=80:45:flags=area,format=gray",
            "-vsync",
            "0",
            "-threads",
            "1",
            "-f",
            "rawvideo",
            "pipe:1",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let mut stream = child.stdout.take().unwrap();
    let mut frame = [0; N];
    let mut tracker = Tracker::new();
    // USB negotiation and exposure setup can take longer than a frame stall.
    let mut deadline = Duration::from_secs(8);
    loop {
        timeout(deadline, stream.read_exact(&mut frame)).await??;
        deadline = Duration::from_secs(3);
        let room = s.doc.lock().await;
        let packet = tracker.sample(&frame, &room["interaction"]);
        drop(room);
        let mut live = s.live.lock().await;
        live.camera.state = Some(if packet.is_empty() {
            "learning"
        } else {
            "tracking"
        });
        live.motion = (now(), packet);
    }
}

struct Tracker {
    background: [f32; N],
    previous: [i16; N],
    warmup: u8,
    seq: u16,
}

impl Tracker {
    fn new() -> Self {
        Self {
            background: [0.; N],
            previous: [0; N],
            warmup: 30,
            seq: 0,
        }
    }

    fn sample(&mut self, pixels: &[u8; N], settings: &V) -> Vec<u16> {
        let mirror = settings["mirror"] != false;
        let sensitivity = settings["sensitivity"]
            .as_f64()
            .unwrap_or(55.)
            .clamp(0., 100.);
        let threshold = (52. - 0.44 * sensitivity) as i16;
        let low_light = settings["lowLight"] == true;
        let faint = (threshold / 2).max(6);
        let learning = self.warmup > 0;
        self.warmup = self.warmup.saturating_sub(1);
        // Compensate for auto-exposure and broad changes in party lighting.
        let mut shifts: [i16; 99] = std::array::from_fn(|i| {
            let j = i * N / 99;
            pixels[j] as i16 - self.background[j] as i16
        });
        let shift = if learning {
            0
        } else {
            *shifts.select_nth_unstable(49).1
        };
        // Test the signed residual before adapting the background. In dim
        // rooms accept weaker contrast only where adjacent cells agree in
        // polarity. This avoids amplifying isolated high-gain sensor noise.
        let residual: [i16; N] =
            std::array::from_fn(|i| pixels[i] as i16 - shift - self.background[i] as i16);
        let mut mask = [0u16; N];
        for (i, &pixel) in pixels.iter().enumerate() {
            let value = pixel as i16 - shift;
            let diff = residual[i];
            let supported = low_light
                && !learning
                && diff.abs() >= faint
                && [i.wrapping_sub(W), i + W, i.wrapping_sub(1), i + 1]
                    .into_iter()
                    .filter(|&j| {
                        j < N
                            && (i.abs_diff(j) == W || i / W == j / W)
                            && residual[j] * diff.signum() >= faint
                    })
                    .count()
                    >= 3;
            if learning || (diff.abs() < threshold && !supported) {
                self.background[i] +=
                    (value as f32 - self.background[i]) * if learning { 0.3 } else { 0.02 };
            } else {
                let j = if mirror { i + W - 1 - 2 * (i % W) } else { i };
                let movement = if supported { faint } else { threshold };
                mask[j] = if (value - self.previous[i]).abs() > movement / 2 {
                    3
                } else {
                    1
                };
            }
            self.previous[i] = value;
        }
        if learning {
            return vec![];
        }
        self.seq = self.seq.wrapping_add(1);
        let mut packet = vec![0; 8 + N / 8];
        packet[0] = 1;
        packet[1] = self.seq;
        let (mut count, mut sx, mut sy) = (0, 0, 0);
        let mut left = W;
        let mut right = 0;
        for (i, &bits) in mask.iter().enumerate() {
            if bits == 0 {
                continue;
            }
            let (x, y) = (i % W, i / W);
            if !(x > 0 && mask[i - 1] > 0 || x + 1 < W && mask[i + 1] > 0)
                || !(i >= W && mask[i - W] > 0 || i + W < N && mask[i + W] > 0)
            {
                continue;
            }
            packet[8 + i / 8] |= bits << (2 * (i % 8));
            count += 1;
            sx += x;
            sy += y;
            if x < left {
                left = x;
                packet[4..6].copy_from_slice(&[x as u16, y as u16]);
            }
            if x > right || count == 1 {
                right = x;
                packet[6..8].copy_from_slice(&[x as u16, y as u16]);
            }
        }
        if count > 0 {
            packet[2] = (sx / count) as u16;
            packet[3] = (sy / count) as u16;
        }
        packet
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dim_tracking_requires_local_contrast_not_noise_or_an_exposure_step() {
        let mut tracker = Tracker::new();
        let settings = json!({"sensitivity":72,"mirror":false,"lowLight":true});
        for _ in 0..30 {
            tracker.sample(&[25; N], &settings);
        }
        let mut image = [40u8; N];
        for (i, v) in image.iter_mut().enumerate() {
            *v = if (i / W + i % W) % 2 == 0 { 52 } else { 28 };
        }
        // Give the median a neutral reference across the frame.
        for i in 0..99 {
            image[i * N / 99] = 40;
        }
        assert!(
            tracker.sample(&image, &settings)[8..]
                .iter()
                .all(|&v| v == 0)
        );
        image.fill(40);
        for y in 12..30 {
            image[y * W + 10..y * W + 22].fill(53);
            image[y * W + 50..y * W + 62].fill(27);
        }
        let normal = json!({"sensitivity":72,"mirror":false});
        assert!(tracker.sample(&image, &normal)[8..].iter().all(|&v| v == 0));
        let mask = tracker.sample(&image, &settings);
        assert_eq!(mask[8 + 20 * 10 + 2] & 3, 1);
        assert_eq!(mask[8 + 20 * 10 + 7] & 3, 1);
        assert!(
            tracker.sample(&[40; N], &settings)[8..]
                .iter()
                .all(|&v| v == 0)
        );
    }
    #[test]
    fn mask_tracks_motion_and_rejects_global_exposure() {
        let mut tracker = Tracker::new();
        for _ in 0..30 {
            assert!(tracker.sample(&[60; N], &V::Null).is_empty());
        }
        let mut image = [100; N];
        assert!(
            tracker.sample(&image, &V::Null)[8..]
                .iter()
                .all(|&n| n == 0)
        );
        for y in 10..20 {
            image[y * W + 5..y * W + 14].fill(220);
        }
        let moving = tracker.sample(&image, &V::Null);
        assert_eq!(moving.len(), 458);
        assert_eq!(&moving[2..8], &[70, 14, 66, 10, 74, 10]);
        assert_eq!(moving[8 + 10 * 10 + 9] & 3, 3);
        let still = tracker.sample(&image, &json!({"mirror":false}));
        assert_eq!(still[2], 9);
        assert_eq!(still[8 + 10 * 10 + 1] & 3, 1);
    }
}
