"""Optional Ableton Link follower. Run alongside Promin with aalink installed."""
import argparse
import asyncio
import json
import socket
import time


def sample(link):
    """Translate the continuous Link beat into Promin's wall-clock beat anchor."""
    tempo = link.tempo
    if not link.num_peers or not 30 <= tempo <= 240:
        return None
    elapsed_ms = (link.beat % 1) * 60000 / tempo
    return json.dumps([round(tempo), round(time.time() * 1000 - elapsed_ms)]).encode()


async def follow(port):
    from aalink import Link

    link = Link(120)
    link.enabled = True
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            while True:
                payload = sample(link)
                if payload:
                    sock.sendto(payload, ("127.0.0.1", port))
                await asyncio.sleep(0.1)
    finally:
        link.enabled = False


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=9002)
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("port must be in 1..65535")
    try:
        asyncio.run(follow(args.port))
    except KeyboardInterrupt:
        pass
