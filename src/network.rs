//! Radio commands are available only on an enrolled tailnet or a local SSH tunnel.
//! The studio stays unprivileged and never stores Wi-Fi secrets.
use super::{Api, V, json};
use axum::{
    Json,
    extract::{ConnectInfo, connect_info::Connected},
    http::StatusCode,
    serve::IncomingStream,
};
use std::net::{IpAddr, Ipv4Addr};
use tokio::net::TcpListener;

#[derive(Clone)]
pub struct Path {
    pub(super) source: IpAddr,
    destination: Option<IpAddr>,
}

impl Connected<IncomingStream<'_, TcpListener>> for Path {
    fn connect_info(stream: IncomingStream<'_, TcpListener>) -> Self {
        Self {
            source: stream.remote_addr().ip(),
            destination: stream.io().local_addr().ok().map(|a| a.ip()),
        }
    }
}

#[derive(Default)]
pub struct Links {
    ethernet: Option<Ipv4Addr>,
    wifi: Option<Ipv4Addr>,
    tail: Option<Ipv4Addr>,
}

impl Links {
    pub fn read() -> Self {
        let mut links = Links::default();
        for nic in if_addrs::get_if_addrs().unwrap_or_default() {
            let IpAddr::V4(ip) = nic.ip() else { continue };
            if ip.is_link_local() {
                continue;
            }
            match nic.name.as_str() {
                "eth0" => links.ethernet = Some(ip),
                "wlan0" => links.wifi = Some(ip),
                "tailscale0" => links.tail = Some(ip),
                _ => {}
            }
        }
        links
    }

    pub fn advertised(&self, bind: Ipv4Addr) -> Ipv4Addr {
        if bind.is_unspecified() {
            self.ethernet
                .or(self.wifi)
                .or(self.tail)
                .unwrap_or(Ipv4Addr::LOCALHOST)
        } else {
            bind
        }
    }

    fn trusted(&self, path: &Path) -> bool {
        // Never trust forwarding headers on the plain HTTP listener.
        match (path.source, path.destination) {
            (IpAddr::V4(from), Some(IpAddr::V4(to))) => {
                let [a, b, _, _] = from.octets();
                (to.is_loopback() && from.is_loopback())
                    || (Some(to) == self.tail && a == 100 && (64..=127).contains(&b))
            }
            _ => false,
        }
    }
}

fn enabled() -> bool {
    cfg!(target_os = "linux") && std::env::var("PROMIN_WIFI").as_deref() == Ok("1")
}

pub async fn status(ConnectInfo(path): ConnectInfo<Path>) -> Json<V> {
    let links = Links::read();
    Json(json!({"enabled":enabled(), "private":links.trusted(&path),
        "ethernet":links.ethernet,"wifi":links.wifi,"tail":links.tail,"https":std::env::var("PROMIN_HTTPS_HOST").ok()}))
}

pub async fn wifi(ConnectInfo(path): ConnectInfo<Path>, Json(req): Json<V>) -> Api {
    if !enabled() || !Links::read().trusted(&path) {
        return Err((
            StatusCode::FORBIDDEN,
            "Use the board's Tailscale address or an SSH tunnel.".into(),
        ));
    }
    let mut line = serde_json::to_vec(&req).map_err(super::bad)?;
    if line.len() > 2048 {
        return Err(super::bad("Wi-Fi request too large"));
    }
    line.push(b'\n');
    match tokio::time::timeout(std::time::Duration::from_secs(50), exchange(line)).await {
        Ok(Ok(value)) => Ok(Json(value)),
        _ => Err((
            StatusCode::SERVICE_UNAVAILABLE,
            "No response from the board's Wi-Fi helper.".into(),
        )),
    }
}

#[cfg(unix)]
async fn exchange(line: Vec<u8>) -> std::io::Result<V> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut sock = tokio::net::UnixStream::connect("/run/promin-wifi.sock").await?;
    sock.write_all(&line).await?;
    sock.shutdown().await?;
    let mut output = Vec::new();
    sock.take(256 * 1024).read_to_end(&mut output).await?;
    Ok(serde_json::from_slice(&output)?)
}
#[cfg(not(unix))]
async fn exchange(_: Vec<u8>) -> std::io::Result<V> {
    Err(std::io::ErrorKind::Unsupported.into())
}

#[test]
fn admin_path_requires_both_ends() {
    let links = Links {
        tail: Some("100.64.3.2".parse().unwrap()),
        ..Default::default()
    };
    let trusted = |a: &str, b: &str| {
        links.trusted(&Path {
            source: a.parse().unwrap(),
            destination: Some(b.parse().unwrap()),
        })
    };
    assert!(trusted("100.91.1.2", "100.64.3.2"));
    assert!(trusted("127.0.0.1", "127.0.0.1"));
    assert!(!trusted("100.91.1.2", "192.168.1.4"));
    assert!(!trusted("192.168.1.4", "100.64.3.2"));
    assert!(!trusted("100.128.1.2", "100.64.3.2"));
}
