"""Verify that each form entry point checks the session token before dispatch."""
from unittest.mock import patch

from backend import accounts, annotations, panel, profiles, topics
from backend.member_session import require_csrf
from tests.membership_support import MembershipTestCase


class CsrfTests(MembershipTestCase):
    def test_write_entry_points_reject_missing_and_invalid_tokens(self):
        self.member_ready()
        discussion = "/panel?widok=adnotacje&watek=1"
        routes = (
            (accounts, "/auth/google", {}),
            (accounts, "/wyloguj", {}),
            (panel, "/panel", {"action": "welcome"}),
            (panel, "/panel?widok=czlonkowie", {"action": "grant-board", "user_id": 2}),
            (profiles, "/panel?widok=moj-profil", {"action": "save-profile"}),
            (topics, "/panel?widok=tematy", {"action": "create-topic"}),
            (annotations, "/panel?widok=adnotacje", {}),
            (annotations, discussion, {"action": "reply"}),
            (annotations, discussion, {"action": "close"}),
            *[(annotations, f"{discussion}&publikacja={action}", {}) for action in ("preview", "send", "check")],
        )
        for module, path, fields in routes:
            for token in ({}, {"csrf": "invalid"}):
                with self.subTest(path=path, action=fields.get("action"), token=token):
                    with patch.object(module, "require_csrf", wraps=require_csrf) as check:
                        response = self.client.post(path, data=fields | token, base_url=self.base)
                    check.assert_called_once_with()
                    self.assertEqual(response.status_code, 400)

    def test_topics_head_is_read_only(self):
        self.member_ready()
        path = "/panel?widok=tematy"
        with patch.object(topics, "require_csrf", wraps=require_csrf) as check:
            response = self.client.head(path, base_url=self.base)
        check.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, b"")
