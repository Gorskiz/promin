//! Optional board-local capture. Only numeric envelopes reach the room or network.
use crate::{Shared, V, json, live::Meter, now};
use std::{fs, io, path::Path, process::Stdio, time::Duration};
use tokio::{
    io::AsyncReadExt,
    process::Command,
    sync::Mutex,
    time::{sleep, timeout},
};

mod analyzer;
use analyzer::{Analyzer, BLOCK, RATE};

#[derive(Default)]
pub struct Input {
    state: Option<&'static str>,
    device: String,
    reading: Option<Meter>,
}

impl Input {
    fn new(state: &'static str, device: &str) -> Self {
        Self {
            state: Some(state),
            device: device.into(),
            reading: None,
        }
    }

    pub fn status(&self) -> V {
        self.state
            .map_or(V::Null, |state| json!({"state":state,"device":self.device}))
    }

    pub fn meter(&self, t: u64) -> Option<Meter> {
        self.reading
            .map(|m| m.at(t))
            .filter(|m| *m != Meter::default())
    }
}

// ALSA card numbers change on hotplug. Identify USB capture endpoints, then
// open by the stable ALSA id so the analog jack can never become the default.
fn devices(proc: &Path, sys: &Path) -> Vec<(String, String)> {
    let mut found = Vec::new();
    for entry in fs::read_dir(sys).into_iter().flatten().flatten() {
        let name = entry.file_name();
        let Some((card, dev)) = name
            .to_str()
            .and_then(|n| n.strip_prefix("pcmC"))
            .and_then(|n| n.strip_suffix('c'))
            .and_then(|n| n.split_once('D'))
        else {
            continue;
        };
        let (Ok(card), Ok(dev)) = (card.parse::<u32>(), dev.parse::<u32>()) else {
            continue;
        };
        let dir = proc.join(format!("card{card}"));
        let usb = sys.join(format!("card{card}/device/driver"));
        if !dir.join("usbid").is_file()
            && !fs::read_link(usb).is_ok_and(|p| p.ends_with("snd-usb-audio"))
        {
            continue;
        }
        let Ok(id) = fs::read_to_string(dir.join("id")) else {
            continue;
        };
        let id = id.trim();
        if !id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        {
            found.push((format!("plughw:CARD={id},DEV={dev}"), id.to_owned()));
        }
    }
    found.sort();
    found
}

async fn capture(
    doc: &Mutex<V>,
    usb: &Mutex<Input>,
    ready: &tokio::sync::watch::Sender<u64>,
    command: &mut Command,
    device: &str,
) -> io::Result<()> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let mut stream = child.stdout.take().unwrap();
    let mut buffer = [0u8; BLOCK * 2];
    let mut analyzer = Analyzer::default();
    let mut connected = false;
    loop {
        // Read a short period at a time. Also release a wedged USB driver.
        timeout(Duration::from_secs(2), stream.read_exact(&mut buffer)).await??;
        let room = doc.lock().await;
        let settings = &room["audio"];
        if settings["usbMic"] == false {
            break;
        }
        let t = now();
        let reading = analyzer.sample(&buffer, t, settings);
        drop(room);
        let mut input = usb.lock().await;
        if !connected {
            *input = Input::new("listening", device);
            connected = true;
        }
        input.reading = Some(reading);
        drop(input);
        // Wake the projection on each detected beat. Ordinary updates stay
        // paced so camera masks aren't sent at the full USB sample rate.
        if reading.beat_at == t {
            ready.send_replace(t);
        }
    }
    Ok(())
}

pub async fn watch(s: Shared) {
    loop {
        if s.doc.lock().await["audio"]["usbMic"] == false {
            *s.usb.lock().await = Input::new("off", "");
        } else {
            let candidates = devices(Path::new("/proc/asound"), Path::new("/sys/class/sound"));
            if candidates.is_empty() {
                *s.usb.lock().await = Input::new("waiting", "");
            }
            for (pcm, name) in candidates {
                if s.doc.lock().await["audio"]["usbMic"] == false {
                    break;
                }
                let mut command = Command::new("arecord");
                command.args([
                    "-q",
                    "-D",
                    &pcm,
                    "-t",
                    "raw",
                    "-f",
                    "S16_LE",
                    "-r",
                    &RATE.to_string(),
                    "-c",
                    "1",
                    "--period-time=10000",
                    "--buffer-time=80000",
                ]);
                if capture(&s.doc, &s.usb, &s.audio_ready, &mut command, &name).await.is_ok() {
                    *s.usb.lock().await = Input::new("off", "");
                    break;
                }
                *s.usb.lock().await = Input::new("retrying", &name);
            }
        }
        sleep(Duration::from_secs(1)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn capture_stream_eof_reconnect_and_disable() {
        let room = Mutex::new(json!({"audio":{}}));
        let usb = Mutex::new(Input::default());
        let ready = tokio::sync::watch::channel(0).0;
        for id in ["first", "second"] {
            let mut command = Command::new("head");
            command.args(["-c", "4800", "/dev/zero"]);
            let result = capture(&room, &usb, &ready, &mut command, id).await;
            assert_eq!(result.unwrap_err().kind(), io::ErrorKind::UnexpectedEof);
            let input = usb.lock().await;
            assert_eq!(input.status()["device"], id);
            assert_eq!(input.meter(now()).unwrap().level, 0.);
            assert!(input.meter(now() + 601).is_none());
        }
        room.lock().await["audio"]["usbMic"] = json!(false);
        let mut command = Command::new("cat");
        command.arg("/dev/zero");
        capture(&room, &usb, &ready, &mut command, "third").await.unwrap();
        assert_ne!(usb.lock().await.status()["device"], "third");
    }

    #[test]
    fn hotplug_ignores_analog_and_playback_and_survives_renumbering() {
        let root = tempfile::tempdir().unwrap();
        let proc = root.path().join("asound");
        let sys = root.path().join("sound");
        fs::create_dir_all(&sys).unwrap();
        for n in [0, 1, 4] {
            let card = proc.join(format!("card{n}"));
            fs::create_dir_all(&card).unwrap();
            fs::write(
                card.join("id"),
                if n == 0 { "rk817int" } else { "USB_Mic\n" },
            )
            .unwrap();
            if n != 0 {
                fs::write(card.join("usbid"), "1234:abcd").unwrap()
            }
        }
        fs::create_dir(sys.join("pcmC0D0c")).unwrap();
        fs::create_dir(sys.join("pcmC1D0p")).unwrap();
        assert!(devices(&proc, &sys).is_empty());
        for n in [1, 4] {
            let path = sys.join(format!("pcmC{n}D2c"));
            fs::create_dir(&path).unwrap();
            assert_eq!(
                devices(&proc, &sys),
                vec![("plughw:CARD=USB_Mic,DEV=2".into(), "USB_Mic".into())]
            );
            fs::remove_dir(path).unwrap();
            assert!(devices(&proc, &sys).is_empty());
        }
    }
}
