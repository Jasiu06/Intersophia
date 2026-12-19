"""Check that modular route registration keeps public addresses stable."""
from flask import url_for

from database.accounts import create_user, save_access
from database.database import get_db as db
from tests.membership_support import MembershipTestCase


class RoutingTests(MembershipTestCase):
    def test_public_read_precedence_and_guest_routes(self):
        privacy = "/panel?widok=publiczni-wspoladministratorzy"
        combined = privacy + "&publiczny_wycinek=invalid"
        self.assertEqual(self.response(combined).status_code, 404)
        head = self.client.head(combined, base_url=self.base)
        self.assertEqual((head.status_code, head.mimetype, head.data), (200, "application/json", b""))
        post = self.client.post(privacy, base_url=self.base)
        self.assertEqual((post.status_code, post.location), (303, "/logowanie"))
        for view in ("adnotacje", "sesja-adnotacji"):
            with self.subTest(view=view):
                self.assertEqual(self.response(f"/panel?widok={view}").status_code, 401)
        private = self.response("/panel?widok=tematy")
        self.assertEqual((private.status_code, private.location), (303, "/logowanie"))

    def test_member_view_selection_preserves_welcome_and_legacy_access(self):
        self.response(self.invite())
        self.assertEqual(self.callback().location, "/panel")
        for view in ("tematy", "profil", "moj-profil"):
            with self.subTest(view=view):
                response = self.response(f"/panel?widok={view}")
                self.assertEqual((response.status_code, response.location), (303, "/panel"))
        legacy = "/panel?widok=dostep&czlonkowie=usunieci"
        self.assertEqual(self.response(legacy).status_code, 403)
        self.assertEqual(self.bootstrap(self.claims["email"]).exit_code, 0)
        self.assertEqual(self.response(legacy).status_code, 200)
        self.assertEqual(self.client.post("/panel", base_url=self.base, data={
            "action": "welcome", "csrf": self.csrf("/panel"),
        }).status_code, 303)
        response = self.response(legacy)
        self.assertEqual((response.status_code, response.location),
                         (303, "/panel?widok=czlonkowie&czlonkowie=usunieci"))

    def test_public_privacy_list_contains_only_active_administrators(self):
        with self.app.app_context():
            connection = db()
            for index, (name, role, revoked_at) in enumerate((
                ("Zofia Próbna", "guardian", None),
                (" Adam Próbny ", "board", None),
                ("Członek Próbny", "member", None),
                ("Były Członek Zarządu", "board", 1),
                ("  ", "board", None),
            )):
                user_id = create_user(connection, f"privacy-{index}", f"privacy{index}@example.test", name)
                save_access(connection, user_id, role, revoked_at)
            connection.commit()

        response = self.response("/panel?widok=publiczni-wspoladministratorzy")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "no-store")
        self.assertEqual(response.get_json(), {"administrators": ["Adam Próbny", "Zofia Próbna"]})

        with self.app.app_context():
            connection = db()
            connection.execute("UPDATE user_access SET revoked_at=2 WHERE role='guardian'")
            connection.commit()

        self.assertEqual(self.response("/panel?widok=publiczni-wspoladministratorzy").get_json(),
                         {"administrators": ["Adam Próbny"]})

    def test_feature_blueprints_and_legacy_urls(self):
        self.assertEqual(set(self.app.blueprints), {"accounts", "panel", "profiles", "topics", "annotations"})
        for endpoint in ("profiles.panel", "topics.panel", "annotations.panel",
                         "annotations.session", "annotations.public_image"):
            self.assertIn(endpoint, self.app.view_functions)
        with self.app.test_request_context():
            self.assertEqual(url_for("accounts.login"), "/logowanie")
            self.assertEqual(url_for("accounts.logout"), "/wyloguj")
            self.assertEqual(url_for("accounts.google_start"), "/auth/google")
            self.assertEqual(url_for("accounts.google_callback"), "/auth/google/callback")
            self.assertEqual(url_for("accounts.open_invitation", token="test"), "/zaproszenie/test")
            self.assertEqual(url_for("panel.index", widok="tematy"), "/panel?widok=tematy")
            self.assertEqual(url_for("panel.index", widok="moj-profil"), "/panel?widok=moj-profil")
            self.assertEqual(url_for("panel.index", widok="adnotacje"), "/panel?widok=adnotacje")
            self.assertEqual(url_for("panel.index", publiczny_wycinek="test"), "/panel?publiczny_wycinek=test")
        self.assertEqual(self.app.cli.list_commands(None),
                             ["bootstrap-guardian", "close-account", "init-db", "invite", "purge-invitation-history"])
