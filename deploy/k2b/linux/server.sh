#!/bin/bash
set -eu
cd /root/k2
if ! id promin >/dev/null 2>&1; then
    useradd -m -s /bin/bash promin
    # A locked account rejects SSH keys with the dedicated non-PAM sshd.
    usermod -p "$(openssl rand -hex 32 | openssl passwd -6 -stdin)" promin
fi
install -d -m700 -o promin -g promin /home/promin/{.ssh,promin-data}
install -m600 -o promin -g promin /root/.ssh/authorized_keys /home/promin/.ssh/
install -m600 -o promin -g promin promin-keys /home/promin/promin-data/keys
install -m755 -o promin -g promin /usr/local/bin/promin /home/promin/current
install -m755 run-show.sh /opt/run-show.sh
install -m600 ssh-host /etc/ssh/promin_ed25519
cat >/etc/systemd/system/promin-ssh.service <<'EOF'
[Unit]
After=ssh.service
[Service]
ExecStart=/usr/sbin/sshd -D -f /dev/null -h /etc/ssh/promin_ed25519 -p 2222 -o ListenAddress=127.0.0.1 -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o PermitRootLogin=no -o AllowUsers=promin -o "Subsystem=sftp internal-sftp"
Restart=always
[Install]
WantedBy=multi-user.target
EOF
cat >/etc/systemd/system/promin.service <<'EOF'
[Unit]
Description=Promin
[Service]
User=promin
SupplementaryGroups=audio video
Environment=PROMIN_USB_MIC=1 PROMIN_USB_CAMERA=1
WorkingDirectory=/home/promin
ExecStart=/opt/run-show.sh
Restart=always
StandardOutput=null
[Install]
WantedBy=multi-user.target
EOF
tar xzf ts.tgz --strip-components=1
install -m755 tailscale tailscaled /usr/local/bin/
install -d -m700 /var/lib/tailscale
install -m600 ts-state /var/lib/tailscale/tailscaled.state
cat >/etc/systemd/system/tailscaled.service <<'EOF'
[Unit]
After=network.target
[Service]
ExecStart=/usr/local/bin/tailscaled --tun=userspace-networking --state=/var/lib/tailscale/tailscaled.state
Restart=always
RuntimeDirectory=tailscale
[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now promin promin-ssh tailscaled
