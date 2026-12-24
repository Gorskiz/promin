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
    fps: u64,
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
            fps: 0,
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
    sessions: HashMap<String, Session>,
    draft: Option<(u64, u64, V)>,
    sequence: u64,
}

impl Live {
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

    pub fn status(&self, cast: &mut V) {
        let Some(devices) = cast.get_mut("devices").and_then(V::as_array_mut) else {
            return;
        };
        for d in devices {
            if d["live"] != true || d["active"] != true {
                continue;
            }
            let session = d["id"].as_str().and_then(|id| self.sessions.get(id));
            if let Some(v) = session
                && now().saturating_sub(v.seen) < 4000
            {
                d["state"] = json!(if v.fps == 0 {
                    "Renderer stalled"
                } else {
                    "Live"
                });
                d["playing"] = json!(v.playing);
                d["fps"] = json!(v.fps);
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
#[derive(Clone, Copy, Default, PartialEq)]
pub(super) struct Meter {
    seen: u64,
    pub level: f32,
    pub tempo: u64,
    pub beat_at: u64,
}

impl Meter {
    pub fn new(t: u64, level: f32, data: &V) -> Self {
        let mut meter = Self {
            seen: t,
            level: level.clamp(0., 1.),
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

pub async fn preview(State(s): State<Shared>, Json(data): Json<V>) -> Api {
    if let Some(level) = data["level"].as_f64() {
        *s.meter.lock().await = Meter::new(now(), level as f32, &data);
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
    session.playing = data["playing"].as_u64().unwrap_or(0);
    session.fps = data["fps"].as_u64().unwrap_or(0).min(120);
    session.width = data["width"].as_u64().unwrap_or(0).min(1280);
    session.total = data["total"].as_u64().unwrap_or(0);
    session.elapsed = data["elapsed"].as_u64().unwrap_or(0);
    session.preview = data["preview"].as_u64().unwrap_or(0);
    Ok(Json(V::Null))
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
    let feed = stream::unfold((s, key, None), move |(s, key, mut last)| async move {
        loop {
            if last.is_some() {
                tokio::time::sleep(Duration::from_millis(24)).await;
            }
            let meter = *s.meter.lock().await;
            let saved = s.doc.lock().await;
            let mut live = s.live.lock().await;
            live.receiver(&key, host)?;
            let t = now();
            let meter = meter.at(t);
            let (seq, p) = live.snapshot(&saved, t);
            let stamp = (
                p["rev"].as_u64()?,
                seq,
                (meter.level, meter.tempo, meter.beat_at),
            );
            if last == Some(stamp) {
                continue;
            }
            let mut msg = json!({"now":t,"level":meter.level,"tempo":meter.tempo,"beatAt":meter.beat_at,"preview":seq});
            if last.is_none_or(|(r, q, _)| (r, q) != (stamp.0, seq)) {
                let scene = &p["scenes"][p["active"].as_u64()? as usize];
                msg["project"] = json!({"surfaces":p["surfaces"],"scenes":[scene],"active":0,
                    "start":p["start"],"grid":p["grid"],"solo":p["solo"],"black":p["black"],
                    "intensity":p["intensity"],"saturation":p["saturation"],"bpm":p["bpm"]});
                msg["output"] = json!(output);
                msg["media"] = json!(s.media);
            }
            drop(live);
            drop(saved);
            last = Some(stamp);
            return Some((Ok(Event::default().data(msg.to_string())), (s, key, last)));
        }
    });
    Ok(Sse::new(feed).keep_alive(KeepAlive::default()))
}

#[cfg(test)]
mod tests {
    use super::*;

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
