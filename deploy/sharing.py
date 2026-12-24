"""IPv4 internet sharing scoped to the permanent Promin access point."""
from pathlib import Path
import subprocess
import sys

RUN = Path("/run/promin-hotspot")
CONF = Path("/proc/sys/net/ipv4/conf")
UPLINKS = ("eth0", "wlan0")
TABLE = "ip promin_share"


def rules(guarded):
    # Enabling an uplink for return traffic must not turn the board into
    # a router between the venue, Ethernet and Tailscale.
    guards = "\n".join(f'iifname "{name}" drop' for name in guarded)
    return f"""
destroy table {TABLE}
table {TABLE} {{
    chain local {{
        type filter hook input priority -10; policy accept;
        iifname != "promin0" return
        udp sport 68 udp dport 67 accept
        ip saddr != 192.168.77.0/24 drop
        ct state established,related accept
        ip daddr 224.0.0.251 udp dport 5353 accept
        ip daddr 192.168.77.1 udp dport 53 accept
        ip daddr 192.168.77.1 tcp dport {{ 53, 80, 8787 }} accept
        drop
    }}
    chain routed {{
        type filter hook forward priority -10; policy accept;
        iifname "promin0" ip daddr {{ 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/3 }} drop
        iifname "promin0" ip saddr 192.168.77.0/24 oifname {{ "eth0", "wlan0" }} counter accept
        iifname "promin0" drop
        iifname {{ "eth0", "wlan0" }} oifname "promin0" ct state established,related counter accept
        oifname "promin0" drop
        {guards}
    }}
    chain outbound {{
        type nat hook postrouting priority srcnat; policy accept;
        iifname "promin0" ip saddr 192.168.77.0/24 oifname {{ "eth0", "wlan0" }} counter masquerade
    }}
}}
"""


def enable():
    guarded = [name for name in UPLINKS if (CONF / name / "forwarding").read_text().strip() == "0"]
    # Store only the switches we own. ExecStopPost can undo a partial start.
    (RUN / "sharing").write_text(" ".join(guarded))
    subprocess.run(["nft", "-f", "-"], input=rules(guarded), text=True, check=True)
    for name in (*guarded, "promin0"):
        (CONF / name / "forwarding").write_text("1\n")


def unshare():
    marker = RUN / "sharing"
    if not marker.exists():
        return
    guarded = marker.read_text().split()
    for name in ("promin0", *UPLINKS):
        switch = CONF / name / "forwarding"
        if (name == "promin0" or name in guarded) and switch.exists():
            switch.write_text("0\n")
    subprocess.run(["nft", "destroy", "table", "ip", "promin_share"], check=True)
    marker.unlink()


def disable():
    unshare()
    owned = RUN / "owned"
    index = Path("/sys/class/net/promin0/ifindex")
    if owned.exists() and index.exists() and owned.read_text() == index.read_text():
        subprocess.run(["iw", "dev", "promin0", "del"], check=True)
    owned.unlink(missing_ok=True)


if __name__ == "__main__":
    {"enable": enable, "disable": disable}[sys.argv[1]]()
