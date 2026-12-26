//! The cursor and the resulting picture are committed in one room revision.
use serde_json::{Value as V, json};

const DAY: u64 = 86_400_000;
const WEEK: u64 = 7 * DAY;

fn scene(p: &V, cue: &V) -> Option<usize> {
    let id = cue["sceneId"].as_str().filter(|id| !id.is_empty())?;
    let mut matches = p["scenes"]
        .as_array()?
        .iter()
        .enumerate()
        .filter(|(_, s)| s["timelineId"] == id);
    let (i, _) = matches.next()?;
    matches.next().is_none().then_some(i)
}

fn validate(p: &V, cues: &[V], period: u64) -> Option<()> {
    if cues.is_empty() || cues.len() > 256 || !matches!(period, 0 | DAY | WEEK) {
        return None;
    }
    let mut available = 1;
    for cue in cues {
        let at = cue["at"].as_u64()?;
        if at < available || at > 253_402_300_799_999 {
            return None;
        }
        let duration = match cue["event"].as_str() {
            Some("newYear") => 360_000,
            None if cue["event"].is_null() => {
                scene(p, cue)?;
                let tr = &cue["transition"];
                if !matches!(
                    tr["type"].as_str()?,
                    "cut"
                        | "crossfade"
                        | "liquid"
                        | "particle"
                        | "tunnel"
                        | "kaleidoscope"
                        | "zoom"
                ) {
                    return None;
                }
                let ms = tr["ms"].as_u64()?;
                if ms > 30_000 || (ms == 0) != (tr["type"] == "cut") {
                    return None;
                }
                ms.max(1000)
            }
            _ => return None,
        };
        available = at + duration;
    }
    (period == 0 || available <= cues[0]["at"].as_u64()? + period).then_some(())
}

pub fn advance(p: &V, t: u64) -> Option<V> {
    let show = &p["timeline"];
    if show["armed"] != true {
        return None;
    }
    let stop = || {
        let mut next = p.clone();
        next["timeline"]["armed"] = json!(false);
        next["timeline"]["error"] = json!("Schedule changed. Check scene links and cue times.");
        next["nextScene"] = V::Null;
        Some(next)
    };
    let (Some(cues), Some(period), Some(cursor)) = (
        show["cues"].as_array(),
        show["repeatMs"].as_u64(),
        show["cursor"].as_u64(),
    ) else {
        return stop();
    };
    let Some(due) = usize::try_from(cursor)
        .ok()
        .and_then(|i| cues.get(i))
        .and_then(|c| c["at"].as_u64())
    else {
        return stop();
    };
    if t < due {
        return None;
    }
    // Never substitute another scene after deletion or an ambiguous import.
    if validate(p, cues, period).is_none() {
        return stop();
    }
    let first = cues[0]["at"].as_u64()?;
    // Catch up after downtime without replaying stale cues or iterating missed days.
    let shift = if period == 0 {
        0
    } else {
        (t - first) / period * period
    };
    let end = cues.partition_point(|cue| cue["at"].as_u64().unwrap() <= t - shift);
    let cue = &cues[end - 1];
    let start = cue["at"].as_u64()? + shift;
    let mut next = p.clone();
    next["auto"] = json!(false);
    next["grid"] = json!(false);
    next["solo"] = V::Null;
    next["mix"] = V::Null;
    next["start"] = json!(start);
    if cue["event"] == "newYear" {
        next["newYearAt"] = json!(start + 300_000);
        next["timeline"]["takeover"] = next["newYearAt"].clone();
    } else {
        if show["takeover"].is_number() && show["takeover"] == p["newYearAt"] {
            next.as_object_mut()?.remove("newYearAt");
        }
        next["timeline"].as_object_mut()?.remove("takeover");
        next["active"] = json!(scene(p, cue)?);
        next["transition"] = cue["transition"].clone();
    }
    let wrap = end == cues.len() && period != 0;
    let cursor = if wrap { 0 } else { end };
    let offset = shift + if wrap { period } else { 0 };
    if offset != 0 {
        for item in next["timeline"]["cues"].as_array_mut()? {
            item["at"] = json!(item["at"].as_u64()? + offset);
        }
    }
    next["timeline"]["cursor"] = json!(cursor);
    next["timeline"]["armed"] = json!(cursor < cues.len());
    next["nextScene"] = json!(cues[cursor..].iter().find_map(|c| scene(p, c)));
    Some(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn room() -> V {
        json!({"rev":7, "active":0, "black":true, "grid":true, "solo":"s","mix":0.8,
        "scenes":[{"timelineId":"a"},{"timelineId":"b"}],
        "timeline":{"armed":true,"cursor":0,"repeatMs":0,"cues":[
            {"at":10000,"sceneId":"b","transition":{"type":"liquid","ms":1500}},
            {"at":12000,"event":"newYear"},
            {"at":390000,"sceneId":"a","transition":{"type":"cut","ms":0}}
        ]}})
    }

    #[test]
    fn exact_boundary_persists_cursor_and_preserves_blackout() {
        let p = room();
        assert!(advance(&p, 9999).is_none());
        let q = advance(&p, 10000).unwrap();
        assert_eq!(q["active"], 1);
        assert_eq!(q["transition"]["type"], "liquid");
        assert_eq!(q["nextScene"], 0);
        assert_eq!(q["rev"], 7);
        assert_eq!(q["black"], true);
        assert_eq!(q["grid"], false);
        assert!(q["mix"].is_null() && q["solo"].is_null());
        assert!(advance(&q, 11999).is_none());
        assert_eq!(p, room());
    }

    #[test]
    fn late_tick_holds_event_until_return_scene() {
        let q = advance(&room(), 350000).unwrap();
        assert_eq!(q["newYearAt"], 312000);
        assert_eq!(q["timeline"]["cursor"], 2);
        let r = advance(&q, 390123).unwrap();
        assert_eq!(r["start"], 390000);
        assert!(r["newYearAt"].is_null() && r["nextScene"].is_null());
        assert!(advance(&r, 500000).is_none());
    }

    #[test]
    fn repeats_skip_missed_cycles_and_preload_wrap() {
        let mut p = room();
        p["timeline"]["repeatMs"] = json!(WEEK);
        let q = advance(&p, 24 * WEEK + 390000).unwrap();
        assert_eq!(q["nextScene"], 1);
        assert_eq!(q["timeline"]["cues"][0]["at"], 25 * WEEK + 10000);
        assert!(advance(&q, 25 * WEEK).is_none());
        let r = advance(&q, 28 * WEEK + 10500).unwrap();
        assert_eq!(r["start"], 28 * WEEK + 10000);
        assert_eq!(r["timeline"]["cursor"], 1);
    }

    #[test]
    fn bad_cursor_cannot_lock_out_the_playlist() {
        let mut p = room();
        p["timeline"]["cursor"] = json!(9);
        assert_eq!(advance(&p, 12000).unwrap()["timeline"]["armed"], false);
    }

    #[test]
    fn invalid_links_or_overlaps_stop_without_switching() {
        for path in [
            "/scenes/1/timelineId",
            "/timeline/cues/1/at",
            "/timeline/cues/0/transition/type",
        ] {
            let mut p = room();
            *p.pointer_mut(path).unwrap() = json!(10001);
            let q = advance(&p, 50000).unwrap();
            assert_eq!(q["active"], 0);
            assert_eq!(q["timeline"]["armed"], false);
            assert!(q["timeline"]["error"].is_string());
        }
    }
}
