from unittest import TestCase
from unittest.mock import patch
from deploy.wifi import Station, WifiError, scan_rows


class FakeStation(Station):
    def __init__(self):
        self.calls = []
        self.joined = False

    def send(self, line):
        self.calls.append(line)
        if line.startswith(("ADD_NETWORK", "SELECT_NETWORK", "REMOVE_NETWORK")):
            self.changed = True
        if line == "LIST_NETWORKS":
            return "id\tssid\tbssid\tflags\n0\tOriginal\tany\t[CURRENT]"
        if line == "ADD_NETWORK":
            return "1"
        if line == "STATUS":
            if self.joined:
                return "id=1\nssid=Guest\nwpa_state=COMPLETED\nip_address=192.0.2.5"
            return "id=0\nssid=Original\nwpa_state=COMPLETED\nip_address=192.0.2.4"
        return "OK"


class WifiTests(TestCase):
    def setUp(self):
        self.station = FakeStation()
        self.personal = dict(action="save", kind="Personal", ssid="Guest", password="test-password")

    def test_scan_groups_bands_and_decodes_names(self):
        rows = scan_rows(
            "header\n"
            "x\t2432\t-70\t[WPA2-PSK]\tCaf\\xc3\\xa9\n"
            "y\t5420\t-40\t[WPA2-PSK]\tCaf\\xc3\\xa9\n"
            "z\t2432\t-68\t[WPA2-EAP]\tOffice\n"
        )
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["ssid"], "Café")
        self.assertEqual(rows[0]["band"], "5 GHz")
        self.assertEqual(rows[1]["kind"], "Unsupported")

    def test_save_uses_encoded_ssid_and_derived_psk(self):
        self.station.handle(self.personal)
        calls = self.station.calls
        self.assertIn("SET_NETWORK 1 ssid 4775657374", calls)
        self.assertNotIn("test-password", repr(calls))
        self.assertFalse(any(line.startswith("SELECT_NETWORK") for line in calls))
        self.assertIn("SAVE_CONFIG", calls)

    @patch("deploy.wifi.time.sleep")
    def test_dhcp_on_wrong_interface_does_not_commit(self, _):
        with self.assertRaises(WifiError):
            self.station.handle({**self.personal, "action": "join"})
        self.assertIn("SELECT_NETWORK 1", self.station.calls)
        self.assertNotIn("SAVE_CONFIG", self.station.calls)
        self.assertIn("RECONFIGURE", self.station.calls)

    @patch("deploy.wifi.time.sleep")
    def test_commit_after_association_and_dhcp(self, sleep):
        sleep.side_effect = lambda seconds: setattr(self.station, "joined", True)
        self.station.handle({**self.personal, "action": "join"})
        self.assertIn("SAVE_CONFIG", self.station.calls)

    def test_reject_control_characters(self):
        with self.assertRaises(WifiError):
            self.station.handle({**self.personal, "ssid": "bad\nname"})
        self.assertNotIn("ADD_NETWORK", self.station.calls)

    def test_cannot_forget_active_connection(self):
        with self.assertRaises(WifiError):
            self.station.handle(dict(action="forget", ssid="Original"))
        self.assertNotIn("REMOVE_NETWORK 0", self.station.calls)
        self.assertNotIn("RECONFIGURE", self.station.calls)
