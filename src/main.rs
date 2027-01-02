mod control;
mod health;
mod live;
mod network;
mod studio_feed;
mod timeline;
mod usb_audio;
mod usb_camera;
use axum::{
    Json, Router,
    body::Body,
    extract::{Path, State},
    http::{StatusCode, header},
    response::Html,
    routing::{get, post},
};
use serde_json::{Value as V, json};
use std::{
    fs,
    io::{self, Write},
    net::Ipv4Addr,
    path::PathBuf,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::{io::AsyncWriteExt, sync::Mutex};
use tower_http::{cors::CorsLayer, services::ServeDir};
type Error = (StatusCode, String);
type Api = Result<Json<V>, Error>;
type Shared = Arc<Show>;
struct Show {
    live: Mutex<live::Live>,
    displays: Mutex<[(u32, u32, u64); 8]>,
    dir: PathBuf,
    doc: Mutex<V>,
    qr: Mutex<String>,
    media: String,
    meter: Mutex<live::Meter>,
    usb: Mutex<usb_audio::Input>,
    audio_ready: tokio::sync::watch::Sender<u64>,
    link_clock: Mutex<live::Meter>,
    encoder: Mutex<()>,
    feed: studio_feed::Frames,
}
fn bad(e: impl ToString) -> Error {
    (StatusCode::BAD_REQUEST, e.to_string())
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
}
fn token() -> String {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).expect("system randomness");
    u128::from_le_bytes(bytes).to_string()
}
fn atomic(dir: &std::path::Path, name: &str, data: &[u8]) -> io::Result<()> {
    let mut f = tempfile::NamedTempFile::new_in(dir)?;
    f.write_all(data)?;
    f.as_file().sync_all()?;
    f.persist(dir.join(name))?;
    Ok(())
}
fn validate(p: &V) -> Result<(), Error> {
    if p["version"] != 1 {
        return Err(bad("Unknown project version"));
    }
    let scenes = p["scenes"].as_array().ok_or(bad("Missing scenes"))?;
    let surfaces = p["surfaces"].as_array().ok_or(bad("Missing surfaces"))?;
    if scenes.is_empty()
        || scenes.len() > 128
        || surfaces.is_empty()
        || surfaces.len() > 64
        || p["active"].as_u64().unwrap_or(u64::MAX) >= scenes.len() as u64
    {
        return Err(bad("Invalid scene or surface count"));
    }
    let mut ids = std::collections::HashSet::new();
    if !p["assets"].is_array() {
        return Err(bad("Missing library"));
    }
    for s in surfaces {
        let id = s["id"].as_str().ok_or(bad("Missing surface id"))?;
        if !ids.insert(id)
            || scenes
                .iter()
                .any(|scene| !scene["layers"][id]["source"].is_string())
        {
            return Err(bad("Invalid surface binding"));
        }
        let points = s["points"].as_array().ok_or(bad("Missing corners"))?;
        if points.len() != 4
            || points.iter().any(|v| {
                !v.as_array().is_some_and(|a| {
                    a.len() == 2
                        && a.iter()
                            .all(|n| n.as_f64().is_some_and(|x| (0.0..=1.0).contains(&x)))
                })
            })
        {
            return Err(bad("Invalid corners"));
        }
        for i in 0..4 {
            let [a, b, c] = [0, 1, 2].map(|k| {
                let t = &points[(i + k) % 4];
                [t[0].as_f64().unwrap(), t[1].as_f64().unwrap()]
            });
            if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0.00001 {
                return Err(bad("Corners must stay clockwise"));
            }
        }
    }
    Ok(())
}
fn save(s: &Show, current: &mut V, mut next: V) -> Api {
    if next["rev"] != current["rev"] {
        return Err((
            StatusCode::CONFLICT,
            "Another controller made changes. Reload before editing.".into(),
        ));
    }
    validate(&next)?;
    next["rev"] = json!(current["rev"].as_u64().unwrap_or(0) + 1);
    atomic(&s.dir, "room.json", &serde_json::to_vec(&next).unwrap()).map_err(bad)?;
    *current = next;
    Ok(Json(json!(current["rev"])))
}
async fn update(State(s): State<Shared>, Json(next): Json<V>) -> Api {
    let mut p = s.doc.lock().await;
    save(&s, &mut p, next)
}
// Older controllers estimated the clock offset in half milliseconds.
fn started_at(p: &V, fallback: u64) -> u64 {
    p["start"]
        .as_f64()
        .map(|ms| ms.round() as u64)
        .unwrap_or(fallback)
}
// Display geometry is transient. Never modify room revisions when a window resizes.
async fn display(State(s): State<Shared>, Json([output, width, height]): Json<[u32; 3]>) -> Api {
    if !(1..=8).contains(&output) || !(1..=32768).contains(&width) || !(1..=32768).contains(&height) {
        return Err(bad("Invalid display dimensions"));
    }
    s.displays.lock().await[output as usize - 1] = (width, height, now());
    Ok(Json(V::Null))
}

async fn read(State(s): State<Shared>) -> Json<V> {
    let mut p = s.doc.lock().await;
    let t = now();
    if p["timeline"]["armed"] == true {
        if let Some(next) = timeline::advance(&p, t)
            && let Err(e) = save(&s, &mut p, next)
        {
            eprintln!("Timeline failed {e:?}")
        }
    } else if let Some(scenes) = p["scenes"].as_array() {
        let due = scenes
            .iter()
            .position(|c| c["at"].as_u64().is_some_and(|x| x <= t));
        let auto = p["auto"].as_bool() == Some(true)
            && t.saturating_sub(started_at(&p, t))
                >= p["seconds"].as_u64().unwrap_or(30).clamp(2, 86400) * 1000;
        if due.is_some() || auto {
            let idx = due.unwrap_or((p["active"].as_u64().unwrap() as usize + 1) % scenes.len());
            let mut next = p.clone();
            next["active"] = json!(idx);
            next["start"] = json!(t);
            if due.is_some() {
                next["scenes"][idx]["at"] = V::Null;
            }
            if let Err(e) = save(&s, &mut p, next) {
                eprintln!("Cue failed {e:?}")
            }
        }
    }
    let mut status = read_json(&s.dir, "cast.json");
    let (motion, camera) = {
        let mut live = s.live.lock().await;
        if p["recoverCast"] == true {
            live.recover(&status, &s.dir, t);
        }
        live.status(&mut status);
        (live.motion(t).1.to_vec(), live.camera.status())
    };
    let (meter, linked) = live::signals(&s, t).await;
    let usb = s.usb.lock().await.status();
    let displays = (*s.displays.lock().await).map(|(w, h, seen)| {
        (seen != 0 && t.saturating_sub(seen) < 15_000).then_some([w, h])
    });
    Json(
        json!({"usbCamera":camera,"displays":displays,"project":*p,"now":t,"media":s.media,"cast":status,"usbMic":usb,"bands":meter.bands(),"motion":motion,"linked":linked,"level":meter.level,"tempo":meter.tempo,"beatAt":meter.beat_at}),
    )
}
async fn upload(State(s): State<Shared>, Path(ext): Path<String>, mut body: Body) -> Api {
    if !matches!(
        ext.as_str(),
        "mp4" | "webm" | "png" | "jpg" | "jpeg" | "webp" | "mov" | "bake"
    ) {
        return Err(bad("Unsupported file type"));
    }
    let dir = s.dir.join("media");
    let f = tempfile::NamedTempFile::new_in(&dir).map_err(bad)?;
    let mut file = tokio::fs::File::from_std(f.reopen().map_err(bad)?);
    use http_body_util::BodyExt;
    let mut size = 0;
    while let Some(frame) = body.frame().await {
        if let Ok(chunk) = frame.map_err(bad)?.into_data() {
            size += chunk.len();
            if size > 1024 * 1024 * 1024 {
                return Err(bad("Limit is 1 GiB"));
            }
            file.write_all(&chunk).await.map_err(bad)?
        }
    }
    file.flush().await.map_err(bad)?;
    drop(file);
    if size == 0 {
        return Err(bad("Empty upload"));
    }
    let name = if ext == "bake" || ext == "mov" {
        let _encoder = s.encoder.lock().await;
        let name = format!("{}.mp4", token());
        let out = tempfile::NamedTempFile::new_in(&dir).map_err(bad)?;
        let result = tokio::process::Command::new("ffmpeg")
            .kill_on_drop(true)
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-protocol_whitelist",
                "file",
                "-f",
                if ext == "mov" { "mov" } else { "webm" },
                "-i",
            ])
            .arg(f.path())
            .args([
                "-an",
                "-vf",
                "scale=1280:720,fps=30,format=yuv420p",
                "-threads",
                "2",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-crf",
                "19",
                "-maxrate",
                "5M",
                "-bufsize",
                "6M",
                "-g",
                "60",
                "-movflags",
                "+faststart",
                "-f",
                "mp4",
            ])
            .arg(out.path())
            .status()
            .await
            .map_err(bad)?;
        if !result.success() {
            return Err(bad("FFmpeg could not convert this clip"));
        }
        out.persist(dir.join(&name)).map_err(bad)?;
        name
    } else {
        let name = format!("{}.{ext}", token());
        f.persist(dir.join(&name)).map_err(bad)?;
        name
    };
    Ok(Json(json!(name)))
}
fn read_json(dir: &std::path::Path, name: &str) -> V {
    fs::read(dir.join(name))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}
async fn command(State(s): State<Shared>, Json(cmd): Json<V>) -> Api {
    if !matches!(
        cmd["action"].as_str(),
        Some("live" | "play" | "pause" | "resume" | "release" | "scan")
    ) || !cmd["devices"]
        .as_array()
        .is_some_and(|a| a.len() <= 32 && a.iter().all(V::is_string))
        || !matches!(cmd["output"].as_u64(), Some(1..=8))
    {
        return Err(bad("Invalid receiver command"));
    }
    live::command(&s, cmd).await
}
async fn osc(s: Shared, sock: tokio::net::UdpSocket) {
    let mut buf = [0; 2048];
    while let Ok((n, _)) = sock.recv_from(&mut buf).await {
        let Ok((_, rosc::OscPacket::Message(m))) = rosc::decoder::decode_udp(&buf[..n]) else {
            continue;
        };
        if let ("/promin/level", Some(rosc::OscType::Float(f))) = (m.addr.as_str(), m.args.first())
        {
            if f.is_finite() {
                *s.meter.lock().await = live::Meter::new(now(), *f, &V::Null);
            }
            continue;
        }
        let mut p = s.doc.lock().await;
        if p["version"] != 1 {
            continue;
        }
        let mut next = p.clone();
        match (m.addr.as_str(), m.args.first()) {
            ("/promin/scene", Some(rosc::OscType::Int(i))) if *i > 0 => {
                next["active"] = json!(i - 1);
                next["start"] = json!(now())
            }
            ("/promin/blackout", Some(rosc::OscType::Int(i))) => next["black"] = json!(*i != 0),
            ("/promin/bpm", Some(rosc::OscType::Float(f))) if f.is_finite() => {
                next["bpm"] = json!(f.clamp(30., 240.))
            }
            _ => continue,
        }
        let _ = save(&s, &mut p, next);
    }
}
fn modules(receiver: bool) -> Router<Shared> {
    let mut router = Router::new();
    macro_rules! scripts {
        ($($file:literal),*)=>{$(
            router=router.route(concat!("/",$file,".js"),get(||async { ([(header::CONTENT_TYPE,"text/javascript")],include_str!(concat!("../web/",$file,".js"))) }));
        )*};
    }
    scripts!("spray", "fx", "geometry", "interaction", "flow", "acid", "prism", "chroma", "depth");
    if receiver {
        scripts!("beat");
    } else {
        scripts!(
            "audio-tools",
            "fx-tools",
            "map-tools",
            "decks",
            "timeline",
            "control",
            "health",
            "camera"
        );
        router = router
            .route(
                "/decks.css",
                get(|| async {
                    (
                        [(header::CONTENT_TYPE, "text/css")],
                        include_str!("../web/decks.css"),
                    )
                }),
            )
            .route(
                "/timeline.css",
                get(|| async {
                    (
                        [(header::CONTENT_TYPE, "text/css")],
                        include_str!("../web/timeline.css"),
                    )
                }),
            );
    }
    router
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let ip: Ipv4Addr = std::env::args()
        .nth(1)
        .unwrap_or("127.0.0.1".into())
        .parse()?;
    let dir = PathBuf::from(std::env::var_os("PROMIN_DATA").unwrap_or("promin-data".into()));
    fs::create_dir_all(dir.join("media"))?;
    let keys = dir.join("keys");
    let live = if keys.exists() {
        live::Live::restore(
            &read_json(&dir, "request.json"),
            &read_json(&dir, "cast.json"),
        )
    } else {
        live::Live::default()
    };
    if !keys.exists() {
        atomic(&dir, "keys", format!("{} {}", token(), token()).as_bytes())?
    }
    let keys = fs::read_to_string(keys)?;
    let (key, media) = keys.trim().split_once(' ').ok_or("Invalid keys")?;
    let host = format!(
        "{ip}:{}",
        std::env::var("PROMIN_PORT").unwrap_or("8787".into())
    );
    let prefix = format!("/{key}");
    let port = host.rsplit_once(':').unwrap().1.to_owned();
    let mut address = network::Links::read().advertised(ip);
    let url_prefix = prefix.clone();
    let link = move |addr: Ipv4Addr| format!("http://{addr}:{port}{url_prefix}/");
    let url = link(address);
    let state = dir.join("room.json");
    let doc = if state.exists() {
        let p = serde_json::from_slice(&fs::read(state)?)?;
        validate(&p).map_err(|e| e.1)?;
        p
    } else {
        json!({"rev":0})
    };
    let qr = qrcode::QrCode::new(&url)
        .map_err(|_| "QR generation failed")?
        .render::<qrcode::render::svg::Color>()
        .build();
    let media = format!("/m/{media}");
    let s = Arc::new(Show {
        live: Mutex::new(live),
        displays: Mutex::new([(0, 0, 0); 8]),
        dir: dir.clone(),
        doc: Mutex::new(doc),
        qr: Mutex::new(qr),
        media: media.clone(),
        meter: Mutex::new(live::Meter::default()),
        usb: Mutex::new(usb_audio::Input::default()),
        audio_ready: tokio::sync::watch::channel(0).0,
        link_clock: Mutex::new(live::Meter::default()),
        encoder: Mutex::new(()),
        feed: Default::default(),
    });
    if let Ok(addr) = std::env::var("PROMIN_OSC") {
        tokio::spawn(osc(s.clone(), tokio::net::UdpSocket::bind(addr).await?));
    }
    tokio::spawn(control::start(s.clone()));
    if std::env::var("PROMIN_USB_MIC").as_deref() == Ok("1") {
        tokio::spawn(usb_audio::watch(s.clone()));
    }
    let web = Router::new()
        .merge(health::routes())
        .merge(studio_feed::routes())
        .merge(modules(false))
        .route("/network", get(network::status).post(network::wifi))
        .route(
            "/wifi.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/wifi.js"),
                )
            }),
        )
        .route("/state", get(read).post(update))
        .route("/display", post(display))
        .route("/upload/{ext}", post(upload))
        .route("/cast", post(command))
        .route("/preview", post(live::preview))
        .route("/usb-camera", post(usb_camera::control))
        .route("/spray", post(live::spray))
        .route("/monitor", get(live::monitor))
        .route(
            "/rooms",
            get(|| async { Html(include_str!("../web/rooms.html")) }),
        )
        .route(
            "/pair.svg",
            get(|State(s): State<Shared>| async move {
                (
                    [
                        (header::CONTENT_TYPE, "image/svg+xml"),
                        (header::CACHE_CONTROL, "no-store"),
                    ],
                    s.qr.lock().await.clone(),
                )
            }),
        )
        .route(
            "/nye.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/nye.js"),
                )
            }),
        )
        .route(
            "/countdown.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/countdown.js"),
                )
            }),
        )
        .route(
            "/engine.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/engine.js"),
                )
            }),
        )
        .route(
            "/beat.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/beat.js"),
                )
            }),
        )
        .route(
            "/studio.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/studio.js"),
                )
            }),
        )
        .route(
            "/style.css",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/css")],
                    include_str!("../web/style.css"),
                )
            }),
        )
        .with_state(s.clone());
    let app = Router::new()
        .nest("/live", modules(true))
        .route(
            "/live/{key}/",
            get(|| async { Html(include_str!("../web/live.html")) }),
        )
        .route(
            "/live/nye.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/nye.js"),
                )
            }),
        )
        .route(
            "/live/countdown.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/countdown.js"),
                )
            }),
        )
        .route(
            "/live/engine.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/engine.js"),
                )
            }),
        )
        .route(
            "/live/patterns.js",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "text/javascript")],
                    include_str!("../web/patterns.js"),
                )
            }),
        )
        .route("/live/{key}/events", get(live::events))
        .route("/live/{key}/frames/{file}", get(live::frames))
        .route("/live/{key}/report", post(live::report))
        .with_state(s.clone())
        .route(
            "/santa.png",
            get(|| async {
                (
                    [(header::CONTENT_TYPE, "image/png")],
                    &include_bytes!("../web/santa.png")[..],
                )
            }),
        )
        .route("/health", get(|| async { "Promin" }))
        .route(
            &format!("{prefix}/"),
            get(|| async { Html(include_str!("../web/index.html")) }),
        )
        .nest(&prefix, web)
        .merge(
            Router::new()
                .nest_service(&media, ServeDir::new(dir.join("media")))
                .layer(CorsLayer::permissive()),
        );
    let listener = tokio::net::TcpListener::bind(&host).await?;
    println!("Promin {url}");
    atomic(&dir, "url", url.as_bytes())?;
    if ip.is_unspecified() {
        let show = s.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                let next = network::Links::read().advertised(ip);
                if next == address {
                    continue;
                }
                let url = link(next);
                if let Ok(code) = qrcode::QrCode::new(&url)
                    && atomic(&dir, "url", url.as_bytes()).is_ok()
                {
                    *show.qr.lock().await = code.render::<qrcode::render::svg::Color>().build();
                    address = next;
                }
            }
        });
    }
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
            let _ = read(State(s.clone())).await;
        }
    });
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<network::Path>(),
    )
    .await?;
    Ok(())
}
#[test]
fn fractional_clock_offsets_still_advance_the_playlist() {
    assert_eq!(
        started_at(&json!({"start":1798133332151.5}), 0),
        1798133332152
    );
}
#[test]
fn clockwise() {
    let mut p = json!({"version":1,"assets":[],"active":0,"scenes":[{"layers":{"a":{"source":"Grid"}}}],"surfaces":[{"id":"a","points":[[0,0],[1,0],[1,1],[0,1]]}]});
    assert!(validate(&p).is_ok());
    p["surfaces"][0]["points"][2] = json!([0, 0]);
    assert!(validate(&p).is_err());
}
