//! Latest-frame channel shared by the private HDMI renderer and the desktop bridge.
//! Slow clients skip frames instead of buffering a delayed copy of the show.
use crate::{Api, Shared, bad};
use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::State,
    http::header,
    response::IntoResponse,
    routing::get,
};
use futures_util::stream;
use std::{convert::Infallible, time::Instant};
use tokio::sync::watch;

#[derive(Default)]
pub struct Frames(watch::Sender<Option<(Instant, Bytes)>>);

pub fn routes() -> Router<Shared> {
    Router::new().route("/studio-feed", get(view).post(publish))
}

async fn publish(State(s): State<Shared>, jpeg: Bytes) -> Api {
    if !jpeg.starts_with(&[0xff, 0xd8, 0xff]) || !jpeg.ends_with(&[0xff, 0xd9]) {
        return Err(bad("Expected a JPEG frame"));
    }
    s.feed.0.send_replace(Some((Instant::now(), jpeg)));
    Ok(Json(serde_json::Value::Null))
}

async fn view(State(s): State<Shared>) -> impl IntoResponse {
    let mut rx = s.feed.0.subscribe();
    rx.mark_changed();
    let frames = stream::unfold(rx, |mut rx| async move {
        loop {
            rx.changed().await.ok()?;
            let Some((at, jpeg)) = rx.borrow_and_update().clone() else {
                continue;
            };
            if at.elapsed().as_secs() > 1 {
                continue;
            }
            let mut block = format!(
                "--promin\r\nContent-Type: image/jpeg\r\nContent-Length: {}\r\n\r\n",
                jpeg.len()
            )
            .into_bytes();
            block.extend_from_slice(&jpeg);
            block.extend_from_slice(b"\r\n");
            return Some((Ok::<_, Infallible>(block), rx));
        }
    });
    (
        [
            (
                header::CONTENT_TYPE,
                "multipart/x-mixed-replace; boundary=promin",
            ),
            (header::CACHE_CONTROL, "no-store"),
        ],
        Body::from_stream(frames),
    )
}
