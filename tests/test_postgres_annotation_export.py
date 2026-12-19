"""Exercise two concurrent export confirmations against isolated PostgreSQL."""
import os
import time
import unittest
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from threading import Event
from unittest.mock import Mock, patch
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from database import accounts, annotations
from database.database import get_db
from database.postgres import APPLICATION_LOCK
from membership import create_app


class PostgresAnnotationExportTests(unittest.TestCase):
    def setUp(self):
        test_dsn = os.environ.get("INTERSOPHIA_TEST_POSTGRES_DSN")
        if not test_dsn:
            self.skipTest("requires isolated PostgreSQL via INTERSOPHIA_TEST_POSTGRES_DSN")
        settings = conninfo_to_dict(test_dsn)
        host = settings.get("host", "")
        self.assertEqual(settings.get("dbname"), "intersophia_test")
        self.assertTrue(host in {"127.0.0.1", "::1"} or (host.startswith("/") and "," not in host))
        self.assertFalse(settings.get("hostaddr") or settings.get("service"))

        schema = "export_" + uuid4().hex
        self.control = self.enterContext(psycopg.connect(test_dsn, autocommit=True, connect_timeout=5))
        self.control.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        self.addCleanup(self.control.execute, sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
        self.app = create_app({
            "TESTING": True, "SECRET_KEY": "isolated-export-concurrency-test-only",
            "POSTGRES_DSN": make_conninfo(test_dsn, application_name=schema,
                                         options=f"-c search_path={schema} -c statement_timeout=15000"),
            "ANNOTATION_GITHUB_APP_ID": None, "PUBLIC_ORIGIN": "https://dev.intersophia.pl",
        })
        self.worker_name = schema
        result = self.app.test_cli_runner().invoke(args=["init-db"])
        self.assertEqual(result.exit_code, 0, result.output)

    def wait_for_writers(self):
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            waiting = self.control.execute(
                "SELECT count(*) FROM pg_stat_activity WHERE application_name=%s "
                "AND wait_event_type='Lock' AND wait_event='advisory'",
                (self.worker_name,),
            ).fetchone()[0]
            if waiting == 2:
                return
            time.sleep(0.02)
        self.fail("Both PostgreSQL writers must be waiting before either can reserve publication")

    def test_simultaneous_confirmations_reserve_and_create_once(self):
        with self.app.app_context():
            connection = get_db()
            author = accounts.create_user(connection, "test-subject", "test@example.test", "Test")
            draft = str(uuid4())
            annotations.insert_annotation(connection, author, draft, "faq:home", "brand", "/", "Example", b"", 1)
            annotation_id = annotations.find_by_draft(connection, author, draft)["id"]
            annotations.insert_reply(connection, (annotation_id, author, str(uuid4())), "Synthetic reply", 2)

        base = self.app.config["PUBLIC_ORIGIN"]
        path = f"/panel?widok=adnotacje&watek={annotation_id}&publikacja="
        publisher = Mock()
        create_started = Event()
        allow_create_to_finish = Event()

        def finish_create(_title, _body):
            create_started.set()
            if not allow_create_to_finish.wait(timeout=15):
                raise TimeoutError("Test did not release GitHub creation")
            return 71

        publisher.create.side_effect = finish_create
        publisher.find.return_value = None
        self.app.extensions["annotation_github"] = publisher

        def confirmation():
            client = self.app.test_client()
            csrf = uuid4().hex
            with client.session_transaction(base_url=base) as session:
                session.update(user_id=author, csrf=csrf)
            preview = client.post(path + "preview", base_url=base,
                                  data={"csrf": csrf, "title": "Synthetic issue", "summary": "Example"})
            self.assertEqual(preview.status_code, 200)
            return client, {"csrf": csrf, "proof": preview.json["proof"]}

        requests = [confirmation(), confirmation()]
        with (patch.object(annotations, "reserve_publication", wraps=annotations.reserve_publication) as reserve,
              ThreadPoolExecutor(max_workers=2) as workers):
            try:
                # Queue both real transactions before permitting a reservation.
                self.control.execute("SELECT pg_advisory_lock(%s)", (APPLICATION_LOCK,))
                try:
                    responses = [workers.submit(client.post, path + "send", base_url=base, data=form)
                                 for client, form in requests]
                    self.wait_for_writers()
                finally:
                    self.control.execute("SELECT pg_advisory_unlock(%s)", (APPLICATION_LOCK,))
                done, pending = wait(responses, timeout=8, return_when=FIRST_COMPLETED)
                self.assertEqual((len(done), len(pending)), (1, 1))
                checking = done.pop().result()
                self.assertEqual((checking.status_code, checking.json), (200, {"state": "checking", "url": None}))
                self.assertTrue(create_started.wait(timeout=5), "The reserved GitHub creation did not start")
                reserve.assert_called_once()
                publisher.create.assert_called_once()
                publisher.find.assert_called_once()
                marker = publisher.find.call_args.args[0]
                self.assertIn(marker, publisher.create.call_args.args[1].splitlines())
            finally:
                allow_create_to_finish.set()
            published = pending.pop().result(timeout=8)
            self.assertEqual(published.status_code, 200)
            self.assertEqual(published.json,
                             {"state": "published", "url": "https://github.com/OtisRed/Intersophia/issues/71"})
            reserve.assert_called_once()
            publisher.create.assert_called_once()

        with self.app.app_context():
            rows = get_db().execute(
                "SELECT annotation_id,state,issue_number,public_key FROM annotation_publications"
            ).fetchall()
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row["annotation_id"], row["state"], row["issue_number"]),
                         (annotation_id, "published", 71))
        self.assertEqual(marker, f"<!-- intersophia-publication:{row['public_key']} -->")
