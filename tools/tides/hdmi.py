# /// script
# requires-python = ">=3.10"
# dependencies = ["ispc_texcomp==1.0.1"]
# ///
"""Build the optional 720p K2B texture stream for one 12-second Tides master."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import ispc_texcomp as encoder


def encode(source, output):
    info = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
        "stream=width,height,duration", "-of", "json", source,
    ])
    track = json.loads(info)["streams"][0]
    if (track["width"], track["height"]) != (1280, 720) or abs(float(track["duration"]) - 12) > .001:
        raise ValueError("Expected a 12-second 1280 x 720 master")
    settings = encoder.ASTCEncSettings.from_profile("fast", 8, 8)
    command = ["ffmpeg", "-v", "error", "-i", source, "-an", "-vf", "fps=30",
               "-pix_fmt", "rgba", "-f", "rawvideo", "-"]
    # Publish only a complete stream. Each frame contains 160 x 90 ASTC blocks.
    size = 1280 * 720 * 4
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        dest = Path(temp) / "movie.astc"
        with subprocess.Popen(command, stdout=subprocess.PIPE) as decoder, dest.open("wb") as stream:
            for _ in range(360):
                frame = decoder.stdout.read(size)
                if len(frame) != size:
                    raise ValueError("Incomplete video")
                surface = encoder.RGBASurface(frame, 1280, 720)
                # The Python binding returns an oversized buffer.
                stream.write(encoder.compress_blocks_astc(surface, settings)[:160 * 90 * 16])
            if decoder.stdout.read(1):
                raise ValueError("Unexpected extra frames")
        if decoder.returncode or dest.stat().st_size != 82944000:
            raise ValueError("Invalid texture stream")
        dest.replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("master", type=Path)
    parser.add_argument("output", type=Path, help="New file named like the corresponding media clip plus .astc")
    args = parser.parse_args()
    if args.output.exists() or args.output.suffix != ".astc":
        parser.error("Use a new .astc path")
    encode(args.master, args.output)
