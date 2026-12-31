//! Live receivers get a short-lived, read-only stream for a single output.
//! Only the controller can publish a preview. The saved revision always wins.
use super::{Api, Error, Shared, V, atomic, bad, json, now, token, validate};
use axum::{
    Json,
    extract::{ConnectInfo, Path, Query, State},
    http::StatusCode,
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::stream::{self, Stream};
use std::{collections::HashMap, convert::Infallible, net::IpAddr, time::Duration};

struct Session {
    key: String,
    host: IpAddr,
    output: u64,
    started: u64,
    seen: u64,
    healthy: u64,
    retry: u64,
    fps: u64,
    max_gap: u64,
    late_frames: u64,
    startup: Option<String>,
    pulse_mode: Option<String>,
    living_contours: u64,
    playing: u64,
    width: u64,
    total: u64,
    elapsed: u64,
    preview: u64,
}

impl Session {
    fn new(key: String, host: IpAddr, output: u64) -> Self {
        Self {
            key,
            host,
            output,
            started: now(),
            seen: 0,
            healthy: 0,
            retry: 0,
            fps: 0,
            max_gap: 0,
            late_frames: 0,
            startup: None,
            pulse_mode: None,
            living_contours: 0,
            playing: 0,
            width: 0,
            total: 0,
            elapsed: 0,
            preview: 0,
        }
    }
}

#[derive(Default)]
pub struct Live {
    paint: [Paint; 8],
    sessions: HashMap<String, Session>,
    draft: Option<(u64, u64, V)>,
    sequence: u64,
    pub camera: crate::usb_camera::Camera,
    pub motion: (u64, Vec<u16>),
}

impl Live {
    pub fn motion(&self, t: u64) -> (u64, &[u16]) {
        if t.saturating_sub(self.motion.0) < 600 {
            (self.motion.0, &self.motion.1)
        } else {
            (0, &[])
        }
    }

    // A brief server restart should let the receiver reopen its EventSource.
    // Never replay a launch command, even when the receiver is still online.
    pub fn restore(cmd: &V, cast: &V) -> Self {
        let mut live = Self::default();
        if cmd["action"] != "live" || now().abs_diff(cast["updated"].as_u64().unwrap_or(0)) > 18000
        {
            return live;
        }
        for d in cast["devices"].as_array().into_iter().flatten() {
            if d["active"] != true || d["live"] != true || d["output"] != cmd["output"] {
                continue;
            }
            if let Some(id) = d["id"].as_str()
                && cmd["devices"]
                    .as_array()
                    .is_some_and(|ids| ids.contains(&d["id"]))
                && let Some(key) = cmd["sessions"][id].as_str()
                && key.parse::<u128>().is_ok()
                && let Some(host) = d["host"].as_str().and_then(|v| v.parse().ok())
                && let Some(output @ 1..=8) = d["output"].as_u64()
            {
                live.sessions
                    .insert(id.into(), Session::new(key.into(), host, output));
            }
        }
        live
    }

    fn receiver(&mut self, key: &str, host: IpAddr) -> Option<&mut Session> {
        self.sessions.values_mut().find(|v| {
            v.key == key && v.host == host && now().saturating_sub(v.seen.max(v.started)) < 45000
        })
    }

    // A separate mailbox avoids overwriting operator commands. Retry only
    // while the host-bound session is still valid. The worker checks ownership.
    pub fn recover(&mut self, cast: &V, dir: &std::path::Path, t: u64) {
        if t.abs_diff(cast["updated"].as_u64().unwrap_or(0)) > 5000 {
            return;
        }
        let mut targets = json!({});
        for d in cast["devices"].as_array().into_iter().flatten() {
            if d["recoverable"] != true || d["active"] != true || d["live"] != true {
                continue;
            }
            let Some(id) = d["id"].as_str() else { continue };
            let Some(session) = self.sessions.get_mut(id) else {
                continue;
            };
            let age = t.saturating_sub(session.started.max(session.healthy));
            if age >= 15000
                && t.saturating_sub(session.started.max(session.seen)) < 44000
                && session.retry < 2
                && age >= 15000 * (1 + session.retry)
            {
                targets[id] = json!(session.key);
                session.retry += 1;
            }
        }
        if targets.as_object().is_some_and(|o| !o.is_empty()) {
            let message = json!({"at":t,"targets":targets});
            if let Err(e) = atomic(dir, "recover.json", message.to_string().as_bytes()) {
                eprintln!("Recovery failed {e}")
            }
        }
    }
    pub fn status(&self, cast: &mut V) {
        let Some(devices) = cast.get_mut("devices").and_then(V::as_array_mut) else {
            return;
        };
        for d in devices {
            if d["live"] != true || d["active"] != true {
                continue;
            }
            let session = d["id"].as_str().and_then(|id| self.sessions.get(id));
            if let Some(stage) = session.and_then(|v| v.startup.as_ref()) {
                d["startup"] = json!(stage);
            }
            if let Some(mode) = session.and_then(|v| v.pulse_mode.as_ref()) {
                d["pulseMode"] = json!(mode);
            }
            if let Some(v) = session
                && now().saturating_sub(v.seen) < 4000
            {
                d["state"] = json!(if v.fps == 0 {
                    "Renderer stalled"
                } else {
                    "Live"
                });
                d["playing"] = json!(v.playing);
                d["livingContours"] = json!(v.living_contours);
                d["fps"] = json!(v.fps);
                d["maxGap"] = json!(v.max_gap);
                d["lateFrames"] = json!(v.late_frames);
                d["width"] = json!(v.width);
                d["total"] = json!(v.total);
                d["elapsed"] = json!(v.elapsed);
                d["preview"] = json!(v.preview);
            } else if session.is_none_or(|v| now().saturating_sub(v.started.max(v.seen)) > 12000) {
                d["state"] = json!("No live frames · cast again");
            }
        }
    }

    fn snapshot<'a>(&'a self, saved: &'a V, t: u64) -> (u64, &'a V) {
        if let Some((time, seq, draft)) = &self.draft
            && draft["rev"] == saved["rev"]
            && t.saturating_sub(*time) < 1500
        {
            return (*seq, draft);
        }
        (0, saved)
    }
}

pub async fn command(s: &Shared, mut cmd: V) -> Api {
    let mut live = s.live.lock().await;
    let mut fresh = HashMap::new();
    cmd["sessions"] = json!({});
    let devices = cmd["devices"].as_array().unwrap().clone();
    if cmd["action"] == "live" {
        let cast = super::read_json(&s.dir, "cast.json");
        if devices.is_empty() {
            return Err(bad("Select a receiver first."));
        }
        for id in &devices {
            let name = id.as_str().unwrap();
            let host = cast["devices"]
                .as_array()
                .and_then(|ds| ds.iter().find(|d| d["id"] == *id))
                .and_then(|d| d["host"].as_str())
                .and_then(|h| h.parse().ok())
                .ok_or(bad("Receiver unavailable. Rescan and select it again."))?;
            let key = token();
            cmd["sessions"][name] = json!(key);
            fresh.insert(
                name.to_owned(),
                Session::new(key, host, cmd["output"].as_u64().unwrap()),
            );
        }
    }
    cmd["nonce"] = json!(token());
    atomic(&s.dir, "request.json", cmd.to_string().as_bytes()).map_err(bad)?;
    if matches!(cmd["action"].as_str(), Some("play" | "live" | "release")) {
        for id in devices {
            live.sessions.remove(id.as_str().unwrap());
        }
        live.sessions.extend(fresh);
    }
    Ok(Json(json!("Requested")))
}

// Never store samples or mic timing in a saved room. OSC can also drive level alone.
const BANDS: [&str; 14] = [
    "sub", "bass", "lowMid", "mid", "presence", "high", "energy", "kick", "snare", "hat", "vocal",
    "build", "drop", "silence",
];
#[derive(Clone, Copy, Default, PartialEq)]
pub(super) struct Meter {
    seen: u64,
    pub level: f32,
    pub tempo: u64,
    pub beat_at: u64,
    bands: Option<[f32; 14]>,
}

impl Meter {
    pub fn analyzed(t: u64, level: f32, bands: [f32; 14], tempo: u64, beat_at: u64) -> Self {
        Self { seen: t, level, bands: Some(bands), tempo, beat_at }
    }

    pub fn bands(&self) -> V {
        self.bands.map_or(V::Null, |values| {
            V::Object(
                BANDS
                    .into_iter()
                    .zip(values)
                    .map(|(k, v)| (k.into(), json!(v)))
                    .collect(),
            )
        })
    }
    pub fn new(t: u64, level: f32, data: &V) -> Self {
        let mut meter = Self {
            seen: t,
            level: level.clamp(0., 1.),
            bands: data["bands"].as_object().map(|obj| {
                BANDS.map(|name| {
                    obj.get(name)
                        .and_then(V::as_f64)
                        .unwrap_or_default()
                        .clamp(0., 1.) as f32
                })
            }),
            ..Self::default()
        };
        if let (Some(tempo @ 60..=200), Some(beat)) =
            (data["tempo"].as_u64(), data["beatAt"].as_u64())
            && beat.abs_diff(t) < 2500
        {
            meter.tempo = tempo;
            meter.beat_at = beat;
        }
        meter
    }
    pub fn at(self, t: u64) -> Self {
        if t.saturating_sub(self.seen) < 600 {
            self
        } else {
            Self::default()
        }
    }
}

pub async fn signals(s: &Shared, t: u64) -> (Meter, bool) {
    let usb = s.usb.lock().await.meter(t);
    let mut meter = match usb {
        Some(value) => value,
        None => s.meter.lock().await.at(t),
    };
    let link = s.link_clock.lock().await.at(t);
    if link.tempo > 0 {
        meter.tempo = link.tempo;
        meter.beat_at = link.beat_at;
    }
    (meter, link.tempo > 0)
}

pub async fn preview(State(s): State<Shared>, Json(data): Json<V>) -> Api {
    if let Some(level) = data["level"].as_f64() {
        *s.meter.lock().await = Meter::new(now(), level as f32, &data);
    }
    if let Some(values) = data["motion"].as_array() {
        if values.len() > 600 {
            return Err(bad("Motion packet too large"));
        }
        let motion = values
            .iter()
            .map(|v| {
                v.as_u64()
                    .and_then(|n| u16::try_from(n).ok())
                    .ok_or_else(|| bad("Invalid motion sample"))
            })
            .collect::<Result<Vec<_>, _>>()?;
        let mut live = s.live.lock().await;
        if !live.camera.active() {
            live.motion = (now(), motion);
        }
    }
    if data["project"].is_null() {
        return Ok(Json(V::Null));
    }
    let mut draft = data;
    let draft = draft["project"].take();
    validate(&draft)?;
    let saved = s.doc.lock().await;
    if saved["rev"] != draft["rev"] {
        return Ok(Json(V::Null));
    }
    let mut live = s.live.lock().await;
    live.sequence = (live.sequence + 1).max(now());
    live.draft = Some((now(), live.sequence, draft));
    Ok(Json(json!(live.sequence)))
}

fn denied() -> Error {
    (StatusCode::NOT_FOUND, "Live session expired".into())
}

// Some receivers decode video into an overlay that WebGL cannot sample.
// Pack smaller frames four seconds to a sheet, keeping both edges under 2048.
pub async fn frames(
    State(s): State<Shared>,
    ConnectInfo(path): ConnectInfo<super::network::Path>,
    Path((key, file)): Path<(String, String)>,
    Query(options): Query<HashMap<String, u16>>,
) -> Api {
    s.live
        .lock()
        .await
        .receiver(&key, path.source)
        .ok_or_else(denied)?;
    let (stem, ext) = file.rsplit_once('.').ok_or_else(denied)?;
    let format = match ext {
        "mp4" => "mov",
        "webm" => "matroska",
        _ => return Err(denied()),
    };
    if stem.is_empty() || !stem.bytes().all(|c| c.is_ascii_digit()) {
        return Err(denied());
    }
    let dir = s.dir.join("media");
    let source = dir.join(&file).canonicalize().map_err(|_| denied())?;
    let edge = options.get("edge").copied().unwrap_or(320);
    let cache = match edge {
        320 => dir.join(format!("{file}.frames")),
        32 | 48 | 64 | 96 | 128 | 192 => dir.join(format!("{file}.frames-{edge}")),
        _ => return Err(bad("Invalid frame size")),
    };
    let cached = || {
        std::fs::read_to_string(cache.join("count"))
            .ok()?
            .trim()
            .parse::<usize>()
            .ok()
    };
    if let Some(n) = cached() {
        return Ok(Json(json!(n)));
    }
    let _guard = s.encoder.lock().await;
    if let Some(n) = cached() {
        return Ok(Json(json!(n)));
    }
    let work = tempfile::tempdir_in(&dir).map_err(bad)?;
    // Count after resampling so a partial final sheet loops without black padding.
    // Bound work and disk use for long files, which retain native playback.
    let tile = if edge <= 128 { "12x10" } else { "6x5" };
    let filter = format!(
        concat!(
            "fps=30,scale={0}:{0}:force_original_aspect_ratio=decrease:force_divisible_by=2,",
            "metadata=mode=add:key=promin:value=1,",
            "metadata=mode=print:key=promin:file=frames.txt,tile={1}"
        ),
        edge, tile
    );
    let result = tokio::process::Command::new("ffmpeg")
        .current_dir(work.path())
        .kill_on_drop(true)
        .args(["-nostdin", "-loglevel", "error", "-threads", "2"])
        .args([
            "-protocol_whitelist",
            "file",
            "-f",
            format,
            "-t",
            "121",
            "-i",
        ])
        .arg(source)
        .args([
            "-map",
            "0:v:0",
            "-an",
            "-filter_threads",
            "2",
            "-vf",
            &filter,
            "-q:v",
            "3",
            "-threads",
            "2",
            "-start_number",
            "0",
            "%d.jpg",
        ])
        .status()
        .await
        .map_err(bad)?;
    if !result.success() {
        return Err(bad("Cannot prepare Cast frames"));
    }
    let count = std::fs::read_to_string(work.path().join("frames.txt"))
        .map_err(bad)?
        .lines()
        .filter(|l| l.starts_with("frame:"))
        .count();
    if !(1..=3600).contains(&count) {
        return Err(bad("Cast frame cache requires a clip up to two minutes"));
    }
    std::fs::write(work.path().join("count"), count.to_string()).map_err(bad)?;
    std::fs::rename(work.path(), cache).map_err(bad)?;
    Ok(Json(json!(count)))
}

pub async fn report(
    State(s): State<Shared>,
    ConnectInfo(path): ConnectInfo<super::network::Path>,
    Path(key): Path<String>,
    Json(data): Json<V>,
) -> Api {
    let mut live = s.live.lock().await;
    let session = live.receiver(&key, path.source).ok_or_else(denied)?;
    session.seen = now();
    session.pulse_mode = data["wallPulse"]
        .as_str()
        .filter(|s| matches!(*s, "surface" | "mesh"))
        .map(str::to_owned);
    session.startup = data["startup"]
        .as_str()
        .filter(|s| s.len() <= 48 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        .map(str::to_owned);
    session.playing = data["playing"].as_u64().unwrap_or(0);
    session.living_contours = data["livingContours"].as_u64().unwrap_or(0);
    session.fps = data["fps"].as_u64().unwrap_or(0).min(120);
    session.max_gap = data["maxGap"].as_u64().unwrap_or(0);
    session.late_frames = data["lateFrames"].as_u64().unwrap_or(0);
    if session.fps > 0 {
        session.healthy = session.seen;
        session.retry = 0;
    }
    session.width = data["width"].as_u64().unwrap_or(0).min(1280);
    session.total = data["total"].as_u64().unwrap_or(0);
    session.elapsed = data["elapsed"].as_u64().unwrap_or(0);
    session.preview = data["preview"].as_u64().unwrap_or(0);
    Ok(Json(json!({"now":now()})))
}

// Keep original indices for deck mixing without exposing the whole controller document.
fn receiver_project(p: &V, seq: u64) -> V {
    let mut out = json!({});
    for k in [
        "surfaces",
        "active",
        "newYearCast",
        "newYearAt",
        "start",
        "grid",
        "solo",
        "black",
        "intensity",
        "saturation",
        "bpm",
        "mix",
        "nextScene",
        "transition",
        "fx",
        "pad",
        "interaction",
        "audio",
    ] {
        if let Some(v) = p.get(k) {
            out[k] = v.clone();
        }
    }
    if seq > 0 {
        out["rehearsalAt"] = p["rehearsalAt"].clone();
    }
    let mut scenes = vec![V::Null; p["scenes"].as_array().map_or(0, Vec::len)];
    for index in [&p["active"], &p["mix"]["index"], &p["nextScene"]] {
        if let Some(i) = index
            .as_u64()
            .and_then(|n| usize::try_from(n).ok())
            .filter(|i| *i < scenes.len())
        {
            scenes[i] = p["scenes"][i].clone();
        }
    }
    out["scenes"] = V::Array(scenes);
    out
}

pub async fn events(
    State(s): State<Shared>,
    ConnectInfo(path): ConnectInfo<super::network::Path>,
    Path(key): Path<String>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, Error> {
    let host = path.source;
    let output = s
        .live
        .lock()
        .await
        .receiver(&key, host)
        .ok_or_else(denied)?
        .output;
    Ok(stream_events(s, Some((key, host)), output))
}

#[derive(Default)]
struct Paint {
    aim: Option<(u64, [u16; 3])>,
    generation: u64,
    segments: Vec<[u16; 6]>,
}

impl Paint {
    fn apply(&mut self, data: &V) -> Result<(), Error> {
        if let Some(value) = data.get("aim") {
            let [x, y, target]: [u16; 3] =
                serde_json::from_value(value.clone()).map_err(|_| bad("Invalid aim"))?;
            if x > 1280 || y > 720 || target > 1 {
                return Err(bad("Invalid aim"));
            }
            self.aim = Some((now(), [x, y, target]));
            if data.get("segments").is_none() {
                return Ok(());
            }
        }
        if data["clear"] == true {
            self.generation += 1;
            self.segments.clear();
            return Ok(());
        }
        let batch: Vec<[u16; 6]> = serde_json::from_value(data["segments"].clone())
            .map_err(|_| bad("Invalid spray stroke"))?;
        if batch.is_empty()
            || batch.len() > 64
            || batch.iter().any(|&[x, y, u, v, color, size]| {
                x.max(u) > 1280 || y.max(v) > 720 || color > 5 || !(3..=48).contains(&size)
            })
        {
            return Err(bad("Invalid spray stroke"));
        }
        if self.segments.len() + batch.len() > 6000 {
            return Err(bad("Wall full. Clear the paint to continue."));
        }
        self.segments.extend(batch);
        Ok(())
    }
}

pub async fn spray(State(s): State<Shared>, Json(data): Json<V>) -> Api {
    let Some(output @ 1..=8) = data["output"].as_u64() else {
        return Err(bad("Choose an output"));
    };
    s.live.lock().await.paint[output as usize - 1].apply(&data)?;
    Ok(Json(V::Null))
}

pub async fn monitor(
    State(s): State<Shared>,
    Query(options): Query<HashMap<String, String>>,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let output = options
        .get("output")
        .and_then(|v| v.parse().ok())
        .unwrap_or(1);
    stream_events(s, None, output.clamp(1, 8))
}

fn stream_events(
    s: Shared,
    key: Option<(String, IpAddr)>,
    output: u64,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    // A watch cursor remembers an onset even while the previous camera
    // event is being written. Only the latest reading is ever needed.
    let beats = s.audio_ready.subscribe();
    let feed = stream::unfold((s, key, None, beats), move |(s, key, mut last, mut beats)| async move {
        loop {
            if last.is_some() {
                // A USB period can arrive just after a monitor update. Wake
                // the local output immediately, keeping Cast traffic paced.
                let interval = Duration::from_millis(24);
                if key.is_none() {
                    let _ = tokio::time::timeout(interval, beats.changed()).await;
                } else {
                    tokio::time::sleep(interval).await;
                }
            }
            let (meter, _) = signals(&s, now()).await;
            let saved = s.doc.lock().await;
            let mut live = s.live.lock().await;
            if let Some((id, host)) = &key {
                live.receiver(id, *host)?;
            }
            let t = now();

            let (seq, p) = live.snapshot(&saved, t);
            let (motion_time, motion) = live.motion(t);
            let paint = &live.paint[output as usize - 1];
            let aim = paint.aim.filter(|(at, _)| t.saturating_sub(*at) < 1200);
            let cursor = (paint.generation, paint.segments.len(), aim);
            let stamp = (
                p["rev"].as_u64()?,
                seq,
                (
                    meter.seen,
                    meter.level,
                    meter.tempo,
                    meter.beat_at,
                    meter.bands,
                    motion_time,
                    cursor,
                ),
            );
            if last == Some(stamp) {
                continue;
            }
            let mut msg = json!({"now":t,"level":meter.level,"tempo":meter.tempo,"beatAt":meter.beat_at,"bands":meter.bands(),"motion":motion,"preview":seq});
            let previous = last.map(|(_, _, signals)| signals.6);
            if previous != Some(cursor) {
                let start = previous
                    .filter(|old| old.0 == cursor.0)
                    .map_or(0, |old| old.1);
                msg["spray"] = json!({
                    "reset": previous.is_none_or(|old| old.0 != cursor.0),
                    "segments": &paint.segments[start..],
                    "aim": aim.map(|(_, point)| point),
                });
            }
            if last.is_none_or(|(r, q, _)| (r, q) != (stamp.0, seq)) {
                msg["project"] = receiver_project(p, seq);
                msg["output"] = json!(output);
                msg["media"] = json!(s.media);
            }
            drop(live);
            drop(saved);
            last = Some(stamp);
            return Some((Ok(Event::default().data(msg.to_string())), (s, key, last, beats)));
        }
    });
    Sse::new(feed).keep_alive(KeepAlive::default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn receiver_keeps_mix_indices_and_omits_unrelated_scenes() {
        let p = json!({"active":2,"mix":{"index":3},"nextScene":0,"scenes":[1,2,3,4],
            "rehearsalAt":123,"newYearAt":456,"profiles":[1],"audio":{"sync":true}});
        let out = receiver_project(&p, 0);
        assert_eq!(out["scenes"], json!([1, null, 3, 4]));
        assert!(out.get("profiles").is_none());
        assert!(out.get("rehearsalAt").is_none());
        assert_eq!(out["newYearAt"], 456);
        assert_eq!(out["audio"], p["audio"]);
        assert_eq!(receiver_project(&p, 1)["rehearsalAt"], 123);
    }

    #[test]
    fn recovery_limits_retries_and_requires_ownership() {
        let mut live = Live::default();
        let mut session = Session::new("session".into(), "192.0.2.1".parse().unwrap(), 1);
        session.started = 1000;
        live.sessions.insert("tv".into(), session);
        let dir = std::env::temp_dir().join(token());
        std::fs::create_dir(&dir).unwrap();
        for (t, owned, retries) in [
            (15999, true, 0),
            (16000, false, 0),
            (16001, true, 1),
            (30000, true, 1),
            (31000, true, 2),
            (41000, true, 2),
        ] {
            let cast = json!({"updated":t,"devices":[{"id":"tv","recoverable":owned,"active":true,"live":true}]});
            live.recover(&cast, &dir, t);
            assert_eq!(live.sessions["tv"].retry, retries);
        }
        let msg: V =
            serde_json::from_slice(&std::fs::read(dir.join("recover.json")).unwrap()).unwrap();
        assert_eq!(msg["at"], 31000);
        std::fs::remove_file(dir.join("recover.json")).unwrap();
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn mic_clock_is_transient_and_bounded() {
        let meter = Meter::new(4000, 1.5, &json!({"tempo":128,"beatAt":3800}));
        assert_eq!(meter.at(4599).tempo, 128);
        assert_eq!(meter.level, 1.);
        assert_eq!(meter.at(4600).beat_at, 0);
        assert_eq!(
            Meter::new(4000, 0., &json!({"tempo":120,"beatAt":1})).tempo,
            0
        );
    }

    #[test]
    fn draft_expires_and_a_commit_supersedes_it() {
        let live = Live {
            draft: Some((100, 5, json!({"rev":1}))),
            ..Live::default()
        };
        assert_eq!(live.snapshot(&json!({"rev":1}), 130).0, 5);
        assert_eq!(live.snapshot(&json!({"rev":2}), 131).0, 0);
        assert_eq!(live.snapshot(&json!({"rev":1}), 1600).0, 0);
    }

    #[test]
    fn restart_only_restores_the_current_live_output() {
        let cmd = json!({"action":"live","devices":["tv"],"output":1,"sessions":{"tv":"4321"}});
        let mut cast = json!({"updated":now(),"devices":[
            {"id":"tv","active":true,"live":true,"host":"192.0.2.1","output":1}
        ]});
        assert_eq!(Live::restore(&cmd, &cast).sessions["tv"].key, "4321");
        assert!(
            Live::restore(&json!({"action":"release"}), &cast)
                .sessions
                .is_empty()
        );
        cast["updated"] = json!(now() - 19000);
        assert!(Live::restore(&cmd, &cast).sessions.is_empty());
        cast["updated"] = json!(now());
        cast["devices"][0]["active"] = json!(false);
        assert!(Live::restore(&cmd, &cast).sessions.is_empty());
    }

    #[test]
    fn stream_is_bound_to_receiver_and_expires_without_reports() {
        let mut live = Live::default();
        let host = "192.0.2.1".parse().unwrap();
        live.sessions
            .insert("tv".into(), Session::new("session".into(), host, 1));
        assert!(live.receiver("session", host).is_some());
        assert!(
            live.receiver("session", "192.0.2.2".parse().unwrap())
                .is_none()
        );
        assert!(live.receiver("other", host).is_none());
        live.sessions.get_mut("tv").unwrap().started = 0;
        assert!(live.receiver("session", host).is_none());
    }
}
