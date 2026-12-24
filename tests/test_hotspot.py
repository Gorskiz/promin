from http.client import HTTPConnection
import json
from pathlib import Path
import tempfile
import threading
from unittest import TestCase
from unittest.mock import patch

from deploy.hotspot import Policy, links
from deploy import portal, sharing, wifi


def link(name, address, up=True):
    return dict(ifname=name, flags=["LOWER_UP"] if up else [],
                addr_info=[dict(family="inet", scope="global", local=address, prefixlen=24)])


class HotspotTests(TestCase):
    def test_mode_change_preserves_the_card_and_never_returns_its_password(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.multiple(wifi, PERMANENT=root / "permanent", CARD=root / "card",
                                TEST=root / "test", HOTSPOT_STATUS=root / "status"):
                card = {"ssid": "Test", "password": "private"}
                wifi.CARD.write_text(json.dumps(card))
                wifi.HOTSPOT_STATUS.write_text("standby")
                station = wifi.Station(None)
                read = {"action": "mode"}
                self.assertEqual(station.handle(read), {"mode": "home", "state": "standby"})
                wifi.TEST.touch()
                pending = station.handle(dict(read, mode="travel"))
                self.assertFalse(wifi.TEST.exists())
                self.assertEqual(pending, {"mode": "travel", "state": "standby"})
                wifi.HOTSPOT_STATUS.write_text("permanent")
                with self.assertRaises(wifi.WifiError):
                    station.handle(dict(read, mode="invalid"))
                self.assertEqual(wifi.Station(None).handle(read), {"mode": "travel", "state": "permanent"})
                station.handle(dict(read, mode="home"))
                self.assertFalse(wifi.PERMANENT.exists())
                self.assertEqual(json.loads(wifi.CARD.read_text()), card)

    def test_permanent_choice_is_saved_separately_from_test(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.multiple(wifi, PERMANENT=root / "permanent", CARD=root / "card",
                                TEST=root / "test", HOTSPOT_STATUS=root / "status"):
                wifi.CARD.write_text("{}")
                wifi.HOTSPOT_STATUS.write_text("standby")
                wifi.hotspot("start-hotspot")
                self.assertTrue(wifi.TEST.exists())
                wifi.hotspot("permanent-hotspot")
                self.assertFalse(wifi.TEST.exists())
                self.assertTrue(wifi.hotspot("card")["permanent"])
                self.assertFalse(wifi.hotspot("automatic-hotspot")["permanent"])

    @patch("deploy.sharing.subprocess.run")
    def test_forwarding_rollback_preserves_preexisting_router(self, run):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.multiple(sharing, CONF=root, RUN=root):
                interfaces = {"eth0": "1", "wlan0": "0", "promin0": "0", "tailscale0": "0"}
                for name, state in interfaces.items():
                    (root / name).mkdir()
                    (root / name / "forwarding").write_text(state)
                sharing.enable()
                self.assertEqual((root / "sharing").read_text(), "wlan0")
                self.assertEqual((root / "wlan0/forwarding").read_text().strip(), "1")
                sharing.disable()
                sharing.disable()
                self.assertEqual(run.call_count, 2)
                for name, state in interfaces.items():
                    self.assertEqual((root / name / "forwarding").read_text().strip(), state)

    def test_permanent_stays_on_across_uplink_transitions(self):
        policy = Policy()
        for now, online in [(0, True), (90, False), (140, True), (400, True)]:
            self.assertTrue(policy.wanted(now, online, False, False, True))
        self.assertFalse(policy.wanted(401, True, True, False, True))
        self.assertTrue(policy.wanted(402, True, False, False, True))
        self.assertFalse(policy.wanted(403, True, False, False, False))

    def test_only_local_uplinks_count(self):
        rows = [link("promin0", "192.168.77.1"), link("tailscale0", "100.64.1.5"),
                link("eth0", "192.168.7.12", False)]
        self.assertEqual(links(rows), (False, False))
        self.assertEqual(links(rows + [link("wlan0", "10.0.0.2")]), (True, False))
        self.assertEqual(links(rows + [link("eth0", "192.168.77.4")]), (False, True))

    def test_grace_periods_and_retry(self):
        policy = Policy()
        self.assertFalse(policy.wanted(0, False, False, False))
        self.assertFalse(policy.wanted(29, False, False, False))
        self.assertTrue(policy.wanted(30, False, False, False))
        self.assertTrue(policy.wanted(50, True, False, False))
        self.assertTrue(policy.wanted(54, False, False, False))
        self.assertTrue(policy.wanted(80, True, False, False))
        self.assertFalse(policy.wanted(100, True, False, False))
        self.assertFalse(policy.wanted(101, False, False, False))
        self.assertTrue(policy.wanted(131, False, False, False))

    def test_test_window_cannot_override_address_conflict(self):
        policy = Policy()
        self.assertTrue(policy.wanted(0, True, False, True))
        self.assertFalse(policy.wanted(1, True, True, True))
        self.assertTrue(policy.wanted(10, True, False, True))
        self.assertFalse(policy.wanted(310, True, False, False))


class PortalTests(TestCase):
    def setUp(self):
        server = portal.ThreadingHTTPServer(("127.0.0.1", 0), portal.Handler)
        self.addr = server.server_address
        thread = threading.Thread(target=server.serve_forever, args=(0.02,))
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)

    def request(self, data=None, **headers):
        conn = HTTPConnection(*self.addr, timeout=2)
        options = {"Host": portal.HOST, "Origin": "http://" + portal.HOST,
                   "Content-Type": "application/json", **headers}
        if data is None:
            conn.request("GET", "/", headers=options)
        else:
            conn.request("POST", "/network", json.dumps(data), options)
        response = conn.getresponse()
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        result = response.status, response.read()
        conn.close()
        return result

    @patch("deploy.portal.radio")
    def test_page_and_setup_commands(self, radio):
        status, page = self.request()
        self.assertEqual(status, 200)
        self.assertIn(b"Connect your board", page)
        radio.return_value = {"nearby": []}
        for op in ("scan", "join"):
            status, payload = self.request({"action": op})
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(payload), radio.return_value)
            radio.assert_called_with({"action": op})

    @patch("deploy.portal.radio")
    def test_reject_admin_and_foreign_requests(self, radio):
        for action in ("mode", "card", "start-hotspot", "stop-hotspot", "permanent-hotspot",
                       "automatic-hotspot", "save", "use", "forget", "status"):
            self.assertEqual(self.request({"action": action})[0], 403)
        for headers in ({"Host": "elsewhere"}, {"Origin": "null"},
                        {"Origin": "http://example.org"}, {"Content-Type": "text/plain"}):
            self.assertEqual(self.request({"action": "join"}, **headers)[0], 403)
        self.assertEqual(self.request({"ssid": "x" * 2050})[0], 413)
        radio.assert_not_called()
