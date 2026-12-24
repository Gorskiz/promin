use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Html,
    routing::{get, post},
};
use rust_cast::{
    CastDevice,
    channels::{
        media::{Media, StreamType},
        receiver::CastDeviceApp,
    },
};
use std::{net::Ipv4Addr, path::PathBuf, sync::Arc};
use tower_http::{cors::CorsLayer, services::ServeFile};

struct Show {
    source: PathBuf,
    output: PathBuf,
    host: String,
    receiver: Option<Ipv4Addr>,
    busy: Arc<tokio::sync::Mutex<()>>,
}
type Failure = (StatusCode, String);
fn check(s: &Show, h: &HeaderMap) -> Result<(), Failure> {
    if h.get("host").is_some_and(|v| v == s.host.as_str()) && h.contains_key("x-promin") {
        Ok(())
    } else {
        Err((
            StatusCode::FORBIDDEN,
            "Open the printed control URL.".into(),
        ))
    }
}

// Clockwise corners starting at top left. Reject folds and near-degenerate edges.
fn filter(p: [f64; 8]) -> Option<String> {
    if !p.iter().all(|x| (0.0..=1.0).contains(x)) {
        return None;
    }
    for i in [0, 2, 4, 6] {
        let j = (i + 2) % 8;
        let k = (i + 4) % 8;
        if (p[j] - p[i]) * (p[k + 1] - p[i + 1]) - (p[j + 1] - p[i + 1]) * (p[k] - p[i]) < 0.005 {
            return None;
        }
    }
    // FFmpeg expects bottom left before bottom right. Black edges extend outside the quad.
    let points = [0, 2, 6, 4]
        .map(|i| format!("{}:{}", p[i] * 1280., p[i + 1] * 720.))
        .join(":");
    Some(format!(
        "fps=30,scale=1280:720,setsar=1,format=yuv420p,drawbox=color=black:t=4,perspective={points}:sense=destination"
    ))
}

async fn render(
    State(s): State<Arc<Show>>,
    h: HeaderMap,
    Json(points): Json<[f64; 8]>,
) -> Result<&'static str, Failure> {
    check(&s, &h)?;
    let _lock = s
        .busy
        .try_lock()
        .map_err(|_| (StatusCode::CONFLICT, "Busy".into()))?;
    let vf = filter(points).ok_or((
        StatusCode::BAD_REQUEST,
        "Keep corners clockwise and separated.".into(),
    ))?;
    let tmp = s.output.with_file_name("next.mp4");
    let status = tokio::process::Command::new("ffmpeg")
        .kill_on_drop(true)
        .args(["-nostdin", "-loglevel", "error", "-y", "-i"])
        .arg(&s.source)
        .args([
            "-an",
            "-vf",
            &vf,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-movflags",
            "+faststart",
        ])
        .arg(&tmp)
        .status()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    if !status.success() {
        return Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            "Render failed. Check server logs.".into(),
        ));
    }
    tokio::fs::rename(tmp, &s.output)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
    Ok("Ready")
}

fn control(
    ip: Ipv4Addr,
    url: String,
    action: String,
) -> Result<String, Box<dyn std::error::Error>> {
    let d = CastDevice::connect_without_host_verification(ip.to_string(), 8009)?;
    d.connection.connect("receiver-0")?;
    let app = if action == "cast" {
        d.receiver
            .launch_app(&CastDeviceApp::DefaultMediaReceiver)?
    } else {
        d.receiver
            .get_status()?
            .applications
            .into_iter()
            .find(|a| a.app_id == "CC1AD845")
            .ok_or("Cast the clip first.")?
    };
    let id = app.transport_id;
    d.connection.connect(id.clone())?;
    if action == "cast" {
        let media = Media {
            content_id: url,
            stream_type: StreamType::Buffered,
            content_type: "video/mp4".into(),
            metadata: None,
            duration: None,
        };
        let status = d.media.load(id, app.session_id, &media)?;
        let entry = status.entries.first().ok_or("No media status")?;
        return Ok(format!("{:?}", entry.player_state));
    }
    let session = d
        .media
        .get_status(id.clone(), None)?
        .entries
        .into_iter()
        .find(|e| e.media.as_ref().is_some_and(|m| m.content_id == url))
        .ok_or("No Promin clip playing.")?;
    let entry = if action == "pause" {
        d.media.pause(id, session.media_session_id)?
    } else {
        d.media.play(id, session.media_session_id)?
    };
    Ok(format!("{:?}", entry.player_state))
}

async fn cast(
    State(s): State<Arc<Show>>,
    h: HeaderMap,
    Path(action): Path<String>,
) -> Result<String, Failure> {
    check(&s, &h)?;
    if !matches!(action.as_str(), "cast" | "pause" | "resume") {
        return Err((StatusCode::NOT_FOUND, "Unknown action".into()));
    }
    let ip = s.receiver.ok_or((
        StatusCode::BAD_REQUEST,
        "Restart with a Chromecast address.".into(),
    ))?;
    let guard = s
        .busy
        .clone()
        .try_lock_owned()
        .map_err(|_| (StatusCode::CONFLICT, "Busy".into()))?;
    if !s.output.exists() {
        return Err((StatusCode::BAD_REQUEST, "Render first.".into()));
    }
    let url = format!("http://{}/show.mp4", s.host);
    tokio::task::spawn_blocking(move || {
        let _guard = guard;
        control(ip, url, action).map_err(|e| (StatusCode::BAD_GATEWAY, e.to_string()))
    })
    .await
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let source = PathBuf::from(
        args.next()
            .ok_or("Usage: promin VIDEO.mp4 [HOST_IP] [CAST_IP]")?,
    )
    .canonicalize()?;
    if !source.is_file() {
        return Err("Expected a video file".into());
    }
    let ip: Ipv4Addr = args.next().unwrap_or("127.0.0.1".into()).parse()?;
    let receiver = args.next().map(|v| v.parse::<Ipv4Addr>()).transpose()?;
    if ip.is_unspecified() || (receiver.is_some() && ip.is_loopback()) {
        return Err("Supply your LAN IP for casting.".into());
    }
    let host = format!("{ip}:8787");
    let dir = tempfile::tempdir()?;
    let output = dir.path().join("show.mp4");
    let app = Router::new()
        .route("/", get(|| async { Html(include_str!("index.html")) }))
        .route("/render", post(render))
        .route("/control/{action}", post(cast))
        .route_service("/source.mp4", ServeFile::new(&source))
        .route(
            "/show.mp4",
            axum::routing::get_service(ServeFile::new(&output)).layer(CorsLayer::permissive()),
        )
        .with_state(Arc::new(Show {
            source,
            output,
            host: host.clone(),
            receiver,
            busy: Default::default(),
        }));
    let listener = tokio::net::TcpListener::bind(&host).await?;
    println!("Promin http://{host}");
    axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}

#[test]
fn mapping_order_and_bounds() {
    assert!(
        filter([0., 0., 1., 0., 1., 1., 0., 1.])
            .unwrap()
            .contains("perspective=0:0:1280:0:0:720:1280:720")
    );
    assert!(filter([0., 0., 1., 1., 1., 0., 0., 1.]).is_none());
    assert!(filter([0., 0., 1., 0., 1., 1., -1., 1.]).is_none());
}
