//! Optional show I/O. No sockets until a destination or listener is configured.
use crate::{Shared, V, json, live::Meter, now, save};
use rosc::{OscMessage, OscPacket, OscType};
use std::{env, io, net::SocketAddrV4, time::Duration};
use tokio::net::UdpSocket;

pub async fn start(s: Shared) {
    if let Ok(addr) = env::var("PROMIN_CONTROL_OSC") {
        let show = s.clone();
        tokio::spawn(async move {
            if let Err(e) = osc(show, &addr).await {
                eprintln!("PROMIN_CONTROL_OSC disabled ({e})");
            }
        });
    }
    if let Ok(port) = env::var("PROMIN_LINK_PORT") {
        let show = s.clone();
        tokio::spawn(async move {
            if let Err(e) = link(show, &format!("127.0.0.1:{port}")).await {
                eprintln!("PROMIN_LINK_PORT disabled ({e})");
            }
        });
    }
    if let Ok(addr) = env::var("PROMIN_ARTNET_OUT") {
        let universe = env::var("PROMIN_ARTNET_UNIVERSE").unwrap_or_else(|_| "0".into());
        if let Err(e) = artnet(s, &addr, &universe).await {
            eprintln!("PROMIN_ARTNET_OUT disabled ({e})");
        }
    }
}

fn link_clock(buf: &[u8], t: u64) -> Option<Meter> {
    let [tempo @ 30..=240, beat] = serde_json::from_slice::<[u64; 2]>(buf).ok()? else {
        return None;
    };
    if beat.abs_diff(t) > 2200 {
        return None;
    }
    let mut meter = Meter::new(t, 0., &V::Null);
    meter.tempo = tempo;
    meter.beat_at = beat;
    Some(meter)
}

async fn link(s: Shared, addr: &str) -> io::Result<()> {
    let sock = UdpSocket::bind(addr.parse::<SocketAddrV4>().map_err(io::Error::other)?).await?;
    let mut buf = [0; 128];
    loop {
        let (n, source) = sock.recv_from(&mut buf).await?;
        if source.ip().is_loopback()
            && let Some(clock) = link_clock(&buf[..n], now())
        {
            *s.link_clock.lock().await = clock;
        }
    }
}

fn number(arg: &OscType) -> Option<f64> {
    let v = match arg {
        OscType::Int(x) => *x as f64,
        OscType::Float(x) => *x as f64,
        OscType::Double(x) => *x,
        OscType::Bool(x) => u8::from(*x) as f64,
        _ => return None,
    };
    v.is_finite().then_some(v)
}

fn select(p: &mut V, index: usize, start: u64) {
    p["active"] = json!(index);
    p["start"] = json!(start);
    p["grid"] = json!(false);
    for key in ["solo", "mix", "nextScene"] {
        p.as_object_mut().unwrap().remove(key);
    }
}

// Chase a running OSC clock. Free-run between packets. Only write on seeks or cue changes.
fn chase(p: &mut V, seconds: f64, t: u64) {
    if !(0.0..=86400.).contains(&seconds) {
        return;
    }
    let cue = p["scenes"]
        .as_array()
        .unwrap()
        .iter()
        .enumerate()
        .filter_map(|(i, scene)| Some((i, scene["timecode"].as_f64()?)))
        .filter(|(_, at)| (0.0..=seconds).contains(at))
        .max_by(|a, b| a.1.total_cmp(&b.1));
    let (i, at) = cue.unwrap_or((p["active"].as_u64().unwrap() as usize, 0.));
    let start = t.saturating_sub(((seconds - at) * 1000.).round() as u64);
    p["auto"] = json!(false);
    if p["active"] != i {
        select(p, i, start);
    } else if crate::started_at(p, 0).abs_diff(start) > 50 {
        p["start"] = json!(start);
    }
}

fn slot(s: &str) -> Option<usize> {
    s.parse::<usize>().ok()?.checked_sub(1)
}

fn apply(p: &mut V, m: &OscMessage, t: u64) -> Option<()> {
    let path = m.addr.strip_prefix("/promin/")?;
    let first = m.args.first()?;
    if let ("pad", OscType::String(name)) = (path, first) {
        if name.len() <= 48 {
            p["pad"] = json!(name);
        }
        return Some(());
    }
    let x = number(first)?;
    let unit = x.clamp(0., 1.);
    match path {
        "timecode" => chase(p, x, t),
        "scene" if x.fract() == 0. && x >= 1. && x <= p["scenes"].as_array()?.len() as f64 => {
            select(p, x as usize - 1, t)
        }
        "blackout" => p["black"] = json!(x != 0.),
        "mix" => {
            let active = p["active"].as_u64()?;
            let count = p["scenes"].as_array()?.len() as u64;
            let index = p["mix"]["index"]
                .as_u64()
                .or_else(|| p["nextScene"].as_u64())
                .filter(|i| *i < count && *i != active)
                .unwrap_or((active + 1) % count);
            if index == active || unit == 0. {
                p.as_object_mut()?.remove("mix");
            } else {
                p["mix"] = json!({"index":index,"amount":unit});
            }
        }
        "bpm" | "brightness" | "saturation" => {
            let (key, v) = match path {
                "brightness" => ("intensity", x.clamp(0., 3.)),
                "saturation" => ("saturation", x.clamp(0., 2.)),
                _ => ("bpm", x.clamp(30., 240.)),
            };
            if p[key].as_f64() != Some(v) {
                p[key] = json!(v);
                for scene in p["scenes"].as_array_mut()? {
                    scene.as_object_mut()?.remove("renders");
                }
            }
        }
        _ => match path.split('/').collect::<Vec<_>>().as_slice() {
            ["fx", index, "amount"] => {
                let effect = p["fx"].get_mut(slot(index)?)?.as_object_mut()?;
                effect.insert("amount".into(), json!(unit));
            }
            ["layer", index, key] => {
                let id = p["surfaces"].get(slot(index)?)?["id"].as_str()?.to_owned();
                let i = p["active"].as_u64()? as usize;
                let scene = &mut p["scenes"][i];
                let value = match *key {
                    "opacity" => json!(unit),
                    "speed" => json!(x.clamp(0.25, 4.)),
                    "zoom" => json!(x.clamp(1., 5.)),
                    "panX" | "panY" => json!(x.clamp(-0.5, 0.5)),
                    "react" => json!(x != 0.),
                    "rgb" => {
                        let [r, g, b] =
                            [unit, number(m.args.get(1)?)?, number(m.args.get(2)?)?].map(byte);
                        json!(format!("#{r:02x}{g:02x}{b:02x}"))
                    }
                    _ => return None,
                };
                let key = if *key == "rgb" { "color" } else { *key };
                scene["layers"][id][key] = value;
                scene.as_object_mut()?.remove("renders");
            }
            _ => return None,
        },
    }
    Some(())
}

fn collect(packet: OscPacket, edits: &mut Vec<OscMessage>, level: &mut Option<f32>) {
    match packet {
        OscPacket::Message(m) if m.addr == "/promin/level" => {
            if let Some(x) = m.args.first().and_then(number) {
                *level = Some(x.clamp(0., 1.) as f32);
            }
        }
        OscPacket::Message(m) => edits.push(m),
        OscPacket::Bundle(b) => {
            for item in b.content {
                collect(item, edits, level);
            }
        }
    }
}

async fn osc(s: Shared, addr: &str) -> io::Result<()> {
    let sock = UdpSocket::bind(addr).await?;
    let mut buf = [0; 2049];
    let mut edits = Vec::new();
    loop {
        let (mut n, _) = sock.recv_from(&mut buf).await?;
        let mut level = None;
        // Combine a burst of TouchDesigner channels into one revision.
        for packet_index in 0..64 {
            if n < buf.len()
                && let Ok(([], packet)) = rosc::decoder::decode_udp(&buf[..n])
            {
                collect(packet, &mut edits, &mut level);
            }
            if edits.len() >= 256 || packet_index == 63 {
                break;
            }
            let Ok((size, _)) = sock.try_recv_from(&mut buf) else {
                break;
            };
            n = size;
        }
        let t = now();
        if let Some(x) = level {
            *s.meter.lock().await = Meter::new(t, x, &V::Null);
        }
        if !edits.is_empty() {
            let mut p = s.doc.lock().await;
            if p["version"] == 1 {
                let mut next = p.clone();
                for m in &edits {
                    apply(&mut next, m, t);
                }
                if next != *p
                    && let Err((_, e)) = save(&s, &mut p, next)
                {
                    eprintln!("OSC save failed ({e})");
                }
            }
            edits.clear();
        }
        tokio::time::sleep(Duration::from_millis(40)).await;
    }
}

fn byte(x: f64) -> u8 {
    (255. * x.clamp(0., 1.)).round() as u8
}

fn art_dmx(p: &V, level: f32, universe: u16, seq: u8) -> [u8; 26] {
    let mut data = [0; 26];
    data[..12].copy_from_slice(b"Art-Net\0\x00\x50\x00\x0e");
    data[12] = seq;
    data[14..16].copy_from_slice(&universe.to_le_bytes());
    data[17] = 8;
    if p["version"] != 1 || p["black"] == true {
        return data;
    }
    let i = p["active"].as_u64().unwrap_or_default() as usize;
    let id = p["surfaces"][0]["id"].as_str().unwrap_or_default();
    let layer = &p["scenes"][i]["layers"][id];
    let dmx = &p["scenes"][i]["dmx"];
    let dimmer = p["intensity"].as_f64().unwrap_or(1.).clamp(0., 1.)
        * dmx["dimmer"]
            .as_f64()
            .or_else(|| layer["opacity"].as_f64())
            .unwrap_or(1.)
            .clamp(0., 1.);
    if let Some(rgb) = dmx["color"]
        .as_str()
        .or_else(|| layer["color"].as_str())
        .and_then(|s| s.strip_prefix('#'))
        && rgb.len() == 6
        && let Ok(n) = u32::from_str_radix(rgb, 16)
    {
        for (channel, color) in data[18..21].iter_mut().zip(&n.to_be_bytes()[1..]) {
            *channel = (*color as f64 * dimmer).round() as u8;
        }
    }
    data[21] = byte(dimmer);
    data[22] = byte(level as f64);
    data[23] = (i + 1) as u8;
    data[24] = byte(p["fx"][0]["amount"].as_f64().unwrap_or_default());
    data[25] = byte(p["fx"][1]["amount"].as_f64().unwrap_or_default());
    data
}

async fn artnet(s: Shared, addr: &str, universe: &str) -> io::Result<()> {
    let target: SocketAddrV4 = addr.parse().map_err(io::Error::other)?;
    let universe: u16 = universe.parse().map_err(io::Error::other)?;
    if target.ip().is_multicast()
        || target.ip().is_broadcast()
        || target.ip().is_unspecified()
        || target.port() == 0
        || universe > 32767
    {
        return Err(io::Error::other(
            "expected unicast IPv4 and universe 0..32767",
        ));
    }
    let sock = UdpSocket::bind("0.0.0.0:0").await?;
    let mut tick = tokio::time::interval(Duration::from_millis(50));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut seq = 1;
    loop {
        tick.tick().await;
        let level = crate::live::signals(&s, now()).await.0.level;
        let frame = art_dmx(&*s.doc.lock().await, level, universe, seq);
        sock.send_to(&frame, target).await?;
        seq = seq.wrapping_add(1).max(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn room() -> V {
        json!({"version":1, "active":0, "start":1000, "auto":true, "surfaces":[{"id":"wall"}],
            "scenes":[{"timecode":0, "layers":{"wall":{"color":"#ff8000"}}},
                      {"timecode":10, "layers":{"wall":{}}, "dmx":{"color":"#0040ff","dimmer":0.5}}],
            "fx":[{"type":"Bloom","amount":0.25}]})
    }

    #[test]
    fn clock_and_cue_chase() {
        let mut p = room();
        chase(&mut p, 12.5, 20_000);
        assert_eq!(p["active"], 1);
        assert_eq!(p["auto"], false);
        assert_eq!(p["start"], 17_500);
        let before = p.clone();
        chase(&mut p, 12.59, 20_100);
        assert_eq!(p, before);
        chase(&mut p, 1., 21_000);
        assert_eq!(p["active"], 0);
        assert_eq!(p["start"], 20_000);
        let clock = link_clock(b"[128,4700]", 5000).unwrap();
        assert_eq!((clock.tempo, clock.beat_at), (128, 4700));
        assert_eq!(clock.at(5600).tempo, 0);
        assert!(link_clock(b"[128,4700]", 8000).is_none());
        assert!(link_clock(b"[256,4700]", 5000).is_none());
    }

    #[test]
    fn osc_slots_and_ranges() {
        let mut p = room();
        let mut send = |addr: &str, x| {
            apply(
                &mut p,
                &OscMessage {
                    addr: format!("/promin/{addr}"),
                    args: vec![OscType::Float(x)],
                },
                5000,
            )
        };
        assert!(send("fx/0/amount", 1.).is_none());
        assert!(send("fx/1/amount", f32::NAN).is_none());
        assert!(send("scene", 3.).is_none());
        assert!(send("layer/1/source", 0.).is_none());
        send("fx/1/amount", 2.);
        send("layer/1/opacity", -1.);
        send("mix", 0.5);
        assert_eq!(p["mix"], json!({"index":1,"amount":0.5}));
        assert_eq!(p["fx"][0]["amount"], 1.);
        assert_eq!(p["scenes"][0]["layers"]["wall"]["opacity"], 0.);
    }

    #[test]
    fn artnet_header_channels_override_and_blackout() {
        let mut p = room();
        let frame = art_dmx(&p, 0.5, 0x1234, 7);
        assert_eq!(&frame[..8], b"Art-Net\0");
        assert_eq!(&frame[8..18], &[0, 80, 0, 14, 7, 0, 52, 18, 0, 8]);
        assert_eq!(&frame[18..], &[255, 128, 0, 255, 128, 1, 64, 0]);
        p["active"] = json!(1);
        assert_eq!(&art_dmx(&p, 0., 0, 8)[18..22], &[0, 32, 128, 128]);
        p["black"] = json!(true);
        assert_eq!(&art_dmx(&p, 1., 0, 9)[18..], &[0; 8]);
    }
}
