"""Simulate receiver boundaries without touching a TV."""
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch

from deploy.cast import DEFAULT, Output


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
        media.play_media.reset_mock()
        self.media = media
        with patch("deploy.cast.select", return_value="1.mp4"):
            self.out.tick({})

    def test_request_repeat_then_reload_finished_clip(self):
        self.assertEqual(self.media.send_message.call_args.args[0]["repeatMode"], "REPEAT_SINGLE")
        self.status.player_state = "IDLE"
        self.status.idle_reason = "FINISHED"
        self.out.tick({})
        self.media.play_media.assert_called_once()

    def test_release_on_external_change(self):
        self.status.content_id = "another movie"
        self.out.tick({})
        self.assertFalse(self.out.active)
        self.out.command("release", {})
        self.media.stop.assert_not_called()
        self.media.play_media.assert_not_called()

    def test_pause_survives_finished_notification(self):
        self.out.command("pause", {})
        self.status.player_state = "IDLE"
        self.status.idle_reason = "FINISHED"
        self.out.tick({})
        self.media.play_media.assert_not_called()

    def test_unprepared_scene_holds_and_blackout_switches(self):
        self.out.tick({})
        self.media.play_media.assert_not_called()
        self.out.tick({"black": True})
        self.assertEqual(self.media.play_media.call_args.args[0], "http://host/black.mp4")

    def test_different_app_ends_control(self):
        self.device.app_id = "OTHER"
        self.out.tick({})
        self.assertFalse(self.out.active)
        self.media.play_media.assert_not_called()
