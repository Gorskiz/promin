"""Simulate receiver boundaries without touching a TV."""
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

from deploy.cast import APP_DASHCAST, DEFAULT, Output, disconnect, receiver_base


class ReceiverAddress(TestCase):
    def test_scan_can_discard_unstarted_clients(self):
        receiver = Mock()
        receiver.socket_client.is_alive.return_value = False
        disconnect(receiver)
        receiver.disconnect.assert_not_called()
        receiver.socket_client.disconnect.assert_called_once()
        receiver.socket_client.is_alive.return_value = True
        disconnect(receiver)
        receiver.disconnect.assert_called_once()

    def test_only_hotspot_clients_get_the_stable_address(self):
        lan = "http://192.168.1.4:8787/m/test/"
        ap = "http://192.168.77.1:8787/m/test/"
        self.assertEqual(receiver_base(lan, "192.168.77.15", True), ap)
        self.assertEqual(receiver_base("http://127.0.0.1:8787/m/test/", "192.168.77.15", True), ap)
        self.assertEqual(receiver_base(lan, "192.168.1.6", True), lan)
        self.assertEqual(receiver_base(lan, "192.168.77.15", False), lan)


class LiveReceiver(TestCase):
    @patch("deploy.cast.DashCastController")
    def test_live_does_not_enqueue_clips_or_send_controller_credentials(self, controller):
        device = Mock(app_id=DEFAULT)
        out = Output(device, "http://host:8787/m/private-media/", 1)
        out.command("live", {}, "screen-only")
        controller.return_value.load_url.assert_called_once_with(
            "http://host:8787/live/screen-only/", force=True)
        device.app_id = APP_DASHCAST
        out.tick({"black": True})
        out.tick({"grid": True})
        self.assertTrue(out.live and out.active)
        device.media_controller.send_message.assert_not_called()
        out.command("release", {})
        device.quit_app.assert_called_once()
        self.assertFalse(out.active)

    @patch("deploy.cast.DashCastController")
    def test_recover_only_our_live_session(self, controller):
        device = Mock(app_id=DEFAULT)
        out = Output(device, "http://host/m/key/", 1)
        room = {"recoverCast": True}
        out.command("live", room, "current")
        device.app_id = APP_DASHCAST
        out.tick(room)
        out.recover({}, "current")
        out.recover(room, "expired")
        self.assertEqual(controller.return_value.load_url.call_count, 1)
        out.recover(room, "current")
        self.assertEqual(controller.return_value.load_url.call_count, 2)
        device.app_id = "external"
        out.recover(room, "current")
        self.assertEqual(controller.return_value.load_url.call_count, 2)

    @patch("deploy.cast.DashCastController")
    def test_yield_when_another_app_takes_over(self, _):
        device = Mock(app_id=DEFAULT)
        out = Output(device, "http://host/m/key/", 1)
        out.command("live", {}, "screen")
        device.app_id = APP_DASHCAST
        out.tick({})
        device.app_id = "external"
        out.tick({})
        self.assertFalse(out.live or out.active)
        out.command("release", {})
        device.quit_app.assert_not_called()


class Transport(TestCase):
    def setUp(self):
        media = Mock()
        self.device = SimpleNamespace(media_controller=media, app_id=DEFAULT)
        self.out = Output(self.device, "http://host/", 1)
        self.out.active = True
        self.out.play("1.mp4")
        self.status = media.status
        self.status.content_id = "http://host/1.mp4"
        self.status.player_state = "PLAYING"
        media.send_message.reset_mock()
        self.media = media
        with patch("deploy.cast.select", return_value="1.mp4"):
            self.out.tick({})

    def test_request_repeat_then_reload_finished_clip(self):
        self.out.play('1.mp4')
        queue = self.media.send_message.call_args.args[0]
        self.assertEqual(queue['type'], 'QUEUE_LOAD')
        self.assertEqual(queue['repeatMode'], 'REPEAT_ALL')
        self.media.send_message.reset_mock()
        self.out.owned = True
        self.status.player_state = "IDLE"
        self.status.idle_reason = "FINISHED"
        self.out.tick({})
        self.media.send_message.assert_called_once()

    def test_release_on_external_change(self):
        self.status.content_id = "another movie"
        self.out.tick({})
        self.assertFalse(self.out.active)
        self.out.command("release", {})
        self.media.stop.assert_not_called()
        self.media.send_message.assert_not_called()

    def test_pause_survives_finished_notification(self):
        self.out.command("pause", {})
        self.out.tick({})
        self.media.pause.assert_called_once()
        self.status.player_state = "IDLE"
        self.status.idle_reason = "FINISHED"
        self.out.tick({})
        self.media.send_message.assert_not_called()

    def test_pause_waits_for_playback_after_a_loop(self):
        self.status.player_state = "IDLE"
        self.status.idle_reason = "FINISHED"
        self.out.command("pause", {})
        self.out.tick({})
        self.media.send_message.assert_called_once()
        self.status.player_state = "BUFFERING"
        self.out.tick({})
        self.media.pause.assert_not_called()
        self.status.player_state = "PLAYING"
        self.out.tick({})
        self.media.pause.assert_called_once()

    def test_unprepared_scene_holds_and_blackout_switches(self):
        self.out.tick({})
        self.media.send_message.assert_not_called()
        self.out.tick({"black": True})
        self.assertEqual(self.media.send_message.call_args.args[0]['items'][0]['media']['contentId'], "http://host/black.mp4")

    def test_different_app_ends_control(self):
        self.device.app_id = "OTHER"
        self.out.tick({})
        self.assertFalse(self.out.active)
        self.media.send_message.assert_not_called()

    def request_handoff(self):
        self.device.app_id = "OTHER"
        self.device.wait = Mock()
        self.device.socket_client = Mock()
        with patch("deploy.cast.select", return_value="2.mp4"):
            self.out.command("play", {})
        self.device.socket_client.receiver_controller.launch_app.assert_called_once_with(DEFAULT)
        self.media.send_message.assert_not_called()

    def test_slow_receiver_switch_only_loads_after_confirmation(self):
        self.request_handoff()
        self.device.app_id = None
        self.out.sent -= 10
        self.out.tick({})
        self.media.send_message.assert_not_called()
        self.device.app_id = DEFAULT
        self.out.tick({})
        self.media.send_message.assert_called_once()
        self.assertEqual(self.media.send_message.call_args.args[0]['items'][0]['media']['contentId'], "http://host/2.mp4")

    def test_release_during_handoff_cancels_pending_load(self):
        self.request_handoff()
        self.out.command("release", {})
        self.device.app_id = DEFAULT
        self.out.tick({})
        self.media.send_message.assert_not_called()
        self.media.stop.assert_not_called()

    def test_launch_timeout_does_not_send_media(self):
        self.request_handoff()
        self.out.sent -= 26
        self.out.tick({})
        self.assertFalse(self.out.active)
        self.media.send_message.assert_not_called()
