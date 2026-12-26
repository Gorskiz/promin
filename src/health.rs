use crate::{Api, Error, Shared, bad, save, token, validate};
use axum::{
    Json, Router,
    body::Body,
    extract::{Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use futures_util::{StreamExt, stream};
use serde_json::{Value as V, json};
use std::{collections::BTreeMap, io, path::PathBuf};
use tokio::{
    fs,
    io::{AsyncReadExt, AsyncWriteExt, DuplexStream, duplex},
};

pub fn routes() -> Router<Shared> {
    Router::new()
        .route("/preflight", get(preflight))
        .route("/backup/{rev}", get(backup))
        .route("/restore/{rev}", post(restore))
}

const MAGIC: &[u8; 8] = b"PROMIN1\n";
const BLOCK: usize = 128 * 1024;
const MAX_HEADER: usize = 4 * 1024 * 1024;
const MAX_TOTAL: u64 = 64 << 30;

fn media_name(name: &str) -> bool {
    name.split_once('.').is_some_and(|(id, ext)| {
        !id.is_empty()
            && id.len() <= 80
            && id.bytes().all(|c| c.is_ascii_digit())
            && matches!(ext, "mp4" | "webm" | "png" | "jpg" | "jpeg" | "webp")
    })
}

// Never package a directory tree. Only visit media slots in the saved project,
// including scene renders, grid recordings and library derivatives.
fn visit(v: &mut V, slot: &str, f: &mut impl FnMut(&mut String)) -> Result<(), Error> {
    match v {
        V::Object(map) => {
            map.retain(|k, _| {
                let key = k.to_ascii_lowercase().replace(['-', '_'], "");
                ![
                    "password",
                    "passphrase",
                    "secret",
                    "token",
                    "credential",
                    "accesskey",
                    "wifi",
                    "privatekey",
                    "apikey",
                    "controllerkey",
                    "mediakey",
                ]
                .iter()
                .any(|s| key.contains(s))
                    && !key.ends_with("url")
                    && !key.contains("://")
                    && !matches!(
                        key.as_str(),
                        "key"
                            | "keys"
                            | "network"
                            | "qr"
                            | "psk"
                            | "pin"
                            | "pairing"
                            | "authorization"
                            | "ssid"
                            | "auth"
                            | "passcode"
                    )
            });
            for (key, value) in map {
                visit(
                    value,
                    if slot == "contour" && key == "motion" {
                        "file"
                    } else if matches!(slot, "grids" | "renders") {
                        slot
                    } else {
                        key
                    },
                    f,
                )?;
            }
        }
        V::Array(list) => {
            for item in list {
                visit(item, slot, f)?;
            }
        }
        V::String(name)
            if matches!(
                slot,
                "file" | "poster" | "cast" | "newYearCast" | "grids" | "renders" | "source"
            ) =>
        {
            if media_name(name) {
                f(name);
            } else if slot != "source" || name.contains(['/', '\\', ':', '.']) {
                return Err(bad("Invalid media reference"));
            }
        }
        V::String(value) if value.contains("://") || value.starts_with("/m/") => {
            return Err(bad("Remove private links from room fields before backup"));
        }
        _ => {}
    }
    Ok(())
}

fn inventory(p: &mut V) -> Result<BTreeMap<String, u64>, Error> {
    let mut files = BTreeMap::new();
    visit(p, "", &mut |name| {
        files.insert(name.clone(), 0);
    })?;
    validate(p)?;
    if files.len() > 16384
        || p["assets"].as_array().unwrap().iter().any(|a| {
            !a["file"].as_str().is_some_and(media_name)
                || !a["name"].is_string()
                || a.get("group")
                    .is_some_and(|g| !g.is_null() && !g.is_string())
        })
    {
        return Err(bad("Invalid media library"));
    }
    Ok(files)
}

async fn inspect(s: &Shared) -> Result<(V, BTreeMap<String, u64>), Error> {
    let mut p = s.doc.lock().await.clone();
    let mut files = inventory(&mut p)?;
    let dir = s.dir.join("media");
    for (name, size) in &mut files {
        if let Ok(meta) = fs::symlink_metadata(dir.join(name)).await
            && meta.is_file()
        {
            *size = meta.len();
        }
    }
    Ok((p, files))
}

async fn preflight(State(s): State<Shared>) -> Api {
    let (p, files) = inspect(&s).await?;
    Ok(Json(json!({"rev":p["rev"],"files":files})))
}

// Adler-32 covers both the manifest and media, for accidental corruption.
struct Checksum(u32, u32);
impl Checksum {
    fn add(&mut self, data: &[u8]) {
        for block in data.chunks(5552) {
            for byte in block {
                self.0 += *byte as u32;
                self.1 += self.0;
            }
            self.0 %= 65521;
            self.1 %= 65521;
        }
    }
    fn value(self) -> u32 {
        (self.1 << 16) | self.0
    }
}

fn total(files: &BTreeMap<String, u64>) -> Result<u64, Error> {
    let mut size = 0;
    for &len in files.values() {
        if len == 0 {
            return Err(bad("Missing media. Run the pre-show check."));
        }
        if len > MAX_TOTAL - size {
            return Err(bad("Installation exceeds 64 GiB"));
        }
        size += len;
    }
    Ok(size)
}

async fn pack(
    mut out: DuplexStream,
    dir: PathBuf,
    header: Vec<u8>,
    files: BTreeMap<String, u64>,
) -> io::Result<()> {
    let mut sum = Checksum(1, 0);
    sum.add(&header);
    out.write_all(MAGIC).await?;
    out.write_u32(header.len() as u32).await?;
    out.write_all(&header).await?;
    let mut buf = vec![0; BLOCK];
    for (name, mut left) in files {
        let mut file = fs::File::open(dir.join(name)).await?;
        while left > 0 {
            let chunk = &mut buf[..left.min(BLOCK as u64) as usize];
            file.read_exact(chunk).await?;
            sum.add(chunk);
            out.write_all(chunk).await?;
            left -= chunk.len() as u64;
        }
    }
    out.write_u32(sum.value()).await
}

fn conflict() -> Error {
    (
        StatusCode::CONFLICT,
        "Room changed. Refresh and try again.".into(),
    )
}

async fn backup(State(s): State<Shared>, Path(rev): Path<u64>) -> Result<Response, Error> {
    let (project, files) = inspect(&s).await?;
    if project["rev"] != rev {
        return Err(conflict());
    }
    let header = serde_json::to_vec(&json!({"project":project,"files":files})).map_err(bad)?;
    if header.len() > MAX_HEADER {
        return Err(bad("Room is too large"));
    }
    let len = total(&files)? + header.len() as u64 + 16;
    let (out, input) = duplex(BLOCK);
    // A read error closes the stream short of Content-Length.
    tokio::spawn(pack(out, s.dir.join("media"), header, files));
    let chunks = stream::try_unfold(input, |mut input| async move {
        let mut buf = vec![0; BLOCK];
        let n = input.read(&mut buf).await?;
        buf.truncate(n);
        Ok::<_, io::Error>((n > 0).then_some((buf, input)))
    });
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=promin-{rev}.promin"),
            ),
            (header::CACHE_CONTROL, "no-store".to_string()),
            (header::CONTENT_LENGTH, len.to_string()),
        ],
        Body::from_stream(chunks),
    )
        .into_response())
}

fn invalid(_: impl std::fmt::Display) -> Error {
    bad("Incomplete or invalid Promin backup")
}

async fn unpack(mut input: DuplexStream, s: &Shared, rev: u64) -> Api {
    let mut magic = [0; 8];
    input.read_exact(&mut magic).await.map_err(invalid)?;
    let n = input.read_u32().await.map_err(invalid)? as usize;
    if &magic != MAGIC || n > MAX_HEADER {
        return Err(invalid("header"));
    }
    let mut header = vec![0; n];
    input.read_exact(&mut header).await.map_err(invalid)?;
    let mut sum = Checksum(1, 0);
    sum.add(&header);
    let mut manifest: V = serde_json::from_slice(&header).map_err(invalid)?;
    let fields = manifest
        .as_object_mut()
        .ok_or_else(|| invalid("manifest"))?;
    let mut p = fields.remove("project").ok_or_else(|| invalid("project"))?;
    let files: BTreeMap<String, u64> =
        serde_json::from_value(fields.remove("files").ok_or_else(|| invalid("files"))?)
            .map_err(invalid)?;
    if !inventory(&mut p)?.keys().eq(files.keys()) {
        return Err(invalid("inventory"));
    }
    total(&files)?;
    let mut staged = Vec::new();
    let mut names = BTreeMap::new();
    let mut buf = vec![0; BLOCK];
    for (name, mut left) in files {
        let temp = tempfile::NamedTempFile::new_in(&s.dir).map_err(bad)?;
        let mut file = fs::File::from_std(temp.reopen().map_err(bad)?);
        while left > 0 {
            let chunk = &mut buf[..left.min(BLOCK as u64) as usize];
            input.read_exact(chunk).await.map_err(invalid)?;
            sum.add(chunk);
            file.write_all(chunk).await.map_err(bad)?;
            left -= chunk.len() as u64;
        }
        file.sync_all().await.map_err(bad)?;
        let new = format!("{}.{}", token(), name.split_once('.').unwrap().1);
        names.insert(name, new.clone());
        // Close each handle now, even for libraries larger than the host's fd limit.
        staged.push((temp.into_temp_path(), new));
    }
    if input.read_u32().await.map_err(invalid)? != sum.value()
        || input.read(&mut buf).await.map_err(invalid)? != 0
    {
        return Err(bad("Backup integrity check failed"));
    }
    visit(&mut p, "", &mut |name| *name = names[name].clone())?;
    p["rev"] = json!(rev);
    let mut current = s.doc.lock().await;
    if current["rev"] != rev {
        return Err(conflict());
    }
    // Fresh names avoid replacing files in use. TempPath removes published
    // files on failure until the new room has been committed atomically.
    let mut published = Vec::new();
    for (temp, name) in staged {
        let path = s.dir.join("media").join(name);
        temp.persist_noclobber(&path).map_err(bad)?;
        published.push(tempfile::TempPath::try_from_path(path).map_err(bad)?);
    }
    let result = save(s, &mut current, p)?;
    for mut path in published {
        path.disable_cleanup(true);
    }
    Ok(result)
}

async fn restore(State(s): State<Shared>, Path(rev): Path<u64>, body: Body) -> Api {
    if s.doc.lock().await["rev"] != rev {
        return Err(conflict());
    }
    let (mut out, input) = duplex(BLOCK);
    let receive = async move {
        let mut data = body.into_data_stream();
        while let Some(chunk) = data.next().await {
            out.write_all(&chunk.map_err(invalid)?)
                .await
                .map_err(invalid)?;
        }
        Ok::<_, Error>(())
    };
    let (_, result) = tokio::try_join!(receive, unpack(input, &s, rev))?;
    Ok(result)
}
