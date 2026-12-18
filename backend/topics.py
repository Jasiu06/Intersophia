"""Member topic submissions, voting, moderation and attachments."""
import secrets
import time
from io import BytesIO

from flask import Blueprint, abort, redirect, render_template, request, send_file, url_for

from backend.member_session import ROLE_LABELS, TOKEN, csrf_token, logged_in, require_csrf
from backend.topic_attachments import (
    TOPIC_FILE_LIMIT_MB, TOPIC_LINK_LIMIT, TOPIC_UPLOAD_LIMIT, parse_topic_attachments,
)
from database import topics as repository
from database.database import transaction
from database.statuses import TopicStatus

blueprint = Blueprint("topics", __name__)

TOPIC_MODERATORS = {"board", "guardian"}
TOPIC_TITLE_LIMIT = 120
TOPIC_DESCRIPTION_LIMIT = 1200


@blueprint.endpoint("topics.panel")
def topics_panel(connection, user, _panel_view):
    topics_url = url_for("panel.index", widok="tematy")
    published_url = url_for("panel.index", widok="tematy", stan="opublikowane")
    view_state = {
        "ukryte": TopicStatus.HIDDEN,
        "opublikowane": TopicStatus.PUBLISHED,
    }.get(request.args.get("stan"), TopicStatus.ACTIVE)
    return_url = {
        TopicStatus.ACTIVE: topics_url,
        TopicStatus.HIDDEN: url_for("panel.index", widok="tematy", stan="ukryte"),
        TopicStatus.PUBLISHED: published_url,
    }[view_state]
    moderator = user["role"] in TOPIC_MODERATORS

    def view(error=None, title="", description="", draft=None, editing=None, reading_url=""):
        topics = repository.list_topics(connection, user["id"], view_state, moderator)
        return render_template("member.html", topics_view=True, user=user, role_labels=ROLE_LABELS,
                               csrf=csrf_token(), topics=topics, topic_error=error, topic_title=title,
                               topic_description=description, topic_draft=draft or secrets.token_urlsafe(32),
                               topic_editing=editing, topic_view_state=view_state, topic_moderator=moderator,
                               topics_url=topics_url, topics_return_url=return_url, topics_published_url=published_url,
                               topic_reading_url=reading_url, topic_link_limit=TOPIC_LINK_LIMIT,
                               topic_file_limit=TOPIC_FILE_LIMIT_MB,
                               topic_title_limit=TOPIC_TITLE_LIMIT,
                               topic_description_limit=TOPIC_DESCRIPTION_LIMIT), 400 if error else 200

    if request.method in {"GET", "HEAD"}:
        if "zalacznik" in request.args:
            return download_attachment(connection, user["id"], moderator)
        return view()

    request.max_content_length = TOPIC_UPLOAD_LIMIT
    require_csrf()
    action = request.form.get("action")
    if action not in {"create-topic", "edit-topic", "delete-topic", "hide-topic", "show-topic", "publish-topic",
                      "like-topic", "unlike-topic"}:
        abort(400)
    if action == "create-topic":
        draft = request.form.get("draft", "")
        if not TOKEN.fullmatch(draft):
            abort(400)
        return save_submission(connection, view, topics_url, draft=draft)

    topic_id = request.form.get("topic_id", type=int)
    if not topic_id or not 0 < topic_id <= 2**63 - 1:
        abort(400)
    if action == "edit-topic":
        require_editable_topic(find_topic(connection, topic_id), user["id"])
        return save_submission(connection, view, return_url, topic_id=topic_id)
    if action in {"like-topic", "unlike-topic"}:
        return vote(connection, topic_id, action, return_url)
    return change_status(connection, topic_id, action, return_url, published_url)


def download_attachment(connection, user_id, moderator):
    topic_id = request.args.get("temat", type=int)
    kind = request.args["zalacznik"]
    if kind not in {"reading", "photo"} or not topic_id or not 0 < topic_id <= 2**63 - 1:
        abort(404)
    attachment = repository.find_attachment(connection, topic_id, kind, moderator, user_id)
    if attachment is None:
        abort(404)
    return send_file(BytesIO(attachment["content"]), mimetype=attachment["media_type"],
                     download_name=attachment["filename"], as_attachment=kind == "reading",
                     conditional=False)


def find_topic(connection, topic_id):
    topic = repository.find_topic(connection, topic_id)
    if topic is None or topic["state"] == TopicStatus.DELETED:
        abort(404)
    return topic


def require_unpublished(topic):
    if topic["published"]:
        abort(409, "Temat jest już opublikowany.")


def require_editable_topic(topic, user_id):
    if topic["author_id"] != user_id:
        abort(403)
    require_unpublished(topic)


def save_submission(connection, view, return_url, *, draft=None, topic_id=None):
    title = request.form.get("title", "").strip()
    description = request.form.get("description", "").strip()
    try:
        if not 0 < len(title) <= TOPIC_TITLE_LIMIT or not 0 < len(description) <= TOPIC_DESCRIPTION_LIMIT:
            raise ValueError("Podaj tytuł i krótki opis w podanych limitach.")
        attachments = parse_topic_attachments(request.form, request.files)
    except ValueError as error:
        return view(str(error), title[:TOPIC_TITLE_LIMIT], description[:TOPIC_DESCRIPTION_LIMIT],
                    draft, editing=topic_id,
                    reading_url=request.form.get("reading_url", "").strip()[:TOPIC_LINK_LIMIT])

    with transaction(connection, write=True):
        actor = logged_in()
        if actor is None:
            return redirect(url_for("accounts.login"), code=303)
        if topic_id is None:
            created_id = repository.create_topic(connection, actor["id"], draft, title, description, int(time.time()))
            if created_id is not None:
                repository.save_topic_attachments(connection, created_id, attachments)
        else:
            require_editable_topic(find_topic(connection, topic_id), actor["id"])
            repository.edit_topic(connection, title, description, topic_id)
            repository.save_topic_attachments(connection, topic_id, attachments)
    return redirect(return_url, code=303)


def vote(connection, topic_id, action, return_url):
    with transaction(connection, write=True):
        actor = logged_in()
        if actor is None:
            return redirect(url_for("accounts.login"), code=303)
        topic = find_topic(connection, topic_id)
        require_unpublished(topic)
        if topic["state"] == TopicStatus.HIDDEN:
            abort(404)
        if action == "like-topic":
            repository.like_topic(connection, topic_id, actor["id"])
        else:
            repository.unlike_topic(connection, topic_id, actor["id"])
    return redirect(return_url, code=303)


def change_status(connection, topic_id, action, return_url, published_url):
    with transaction(connection, write=True):
        actor = logged_in()
        if actor is None:
            return redirect(url_for("accounts.login"), code=303)
        topic = find_topic(connection, topic_id)
        if action == "delete-topic":
            require_editable_topic(topic, actor["id"])
            repository.delete_topic(connection, topic_id)
            return redirect(return_url, code=303)
        if actor["role"] not in TOPIC_MODERATORS:
            abort(403)
        if action == "publish-topic":
            if topic["state"] == TopicStatus.HIDDEN:
                abort(409, "Przywróć temat przed oznaczeniem go jako opublikowany.")
            repository.publish_topic(connection, topic_id, actor["id"], int(time.time()))
            return redirect(published_url, code=303)
        require_unpublished(topic)
        if action == "hide-topic":
            repository.hide_topic(connection, topic_id)
        else:
            repository.restore_topic(connection, topic_id)
    return redirect(return_url, code=303)
