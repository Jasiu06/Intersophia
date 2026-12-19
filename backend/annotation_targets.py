"""Validate stored annotation targets and resolve their public view paths."""
import re


ANNOTATION_KEY = re.compile(r"[a-z0-9-]{1,100}")
ANNOTATION_RECT_COORDINATES = r"([0-9]{1,5}),([0-9]{1,5}),([0-9]{1,5}),([0-9]{1,5})"
ANNOTATION_SPACE = re.compile(r"space\|(?:main|header|page)\|" + ANNOTATION_RECT_COORDINATES)
ANNOTATION_REGION_RECT = re.compile(r"@(?:desktop|mobile)/(?:main|header|page)/" + ANNOTATION_RECT_COORDINATES)
FAQ_PAGE_TARGETS = {"page-facebook", "page-messenger", "page-instagram", "page-onenote",
                    "page-discord", "page-login", "page-footer"}
PANEL_HEADER_TARGETS = {"panel-home", "panel-logout"}
PANEL_MEMBER_TARGETS = {"member-panel", "member-nav", "member-nav-invites", "member-nav-topics",
                        "member-nav-access", "member-nav-members", "member-nav-profile"}
PANEL_ANNOTATION_TARGETS = {
    "panel:welcome": {"welcome-title", "community-rules", "welcome-acknowledge"},
    "panel:invites": {"member-panel", "member-nav", "invite-title", "invite-email-label",
                      "invite-create", "invitation-list", "invitation-filter", "member-nav-invites",
                      "member-nav-access", "invite-status-label", "invite-filter-submit"},
    "panel:access": {"member-panel", "member-nav", "access-title", "member-filter",
                     "member-nav-invites", "member-nav-access", "member-filter-active", "member-filter-removed"},
    "panel:topics": {"member-panel", "member-nav", "member-nav-invites", "member-nav-access",
                     "topics-title", "topic-title-label", "topic-description-label", "topic-create", "topic-list"},
    "panel:members": {"members-title", "invite-title", "invite-email-label", "invite-create",
                      "invitation-list", "invitation-filter", "invite-status-label", "invite-filter-submit",
                      "member-filter", "member-filter-active", "member-filter-removed"},
    "panel:profile": {"member-profile-back"},
    "panel:profile-edit": {"my-profile-title", "profile-save"},
}
PANEL_ANNOTATION_PATHS = {
    "panel:access": "/panel?widok=dostep", "panel:topics": "/panel?widok=tematy",
    "panel:members": "/panel?widok=czlonkowie", "panel:profile": "/panel?widok=profil",
    "panel:profile-edit": "/panel?widok=moj-profil",
}


def annotation_path(view, target):
    if view in PANEL_ANNOTATION_TARGETS:
        if target in PANEL_HEADER_TARGETS or target in PANEL_ANNOTATION_TARGETS[view] or (
            view != "panel:welcome" and target in PANEL_MEMBER_TARGETS
        ):
            return PANEL_ANNOTATION_PATHS.get(view, "/panel")
        return None
    if view.startswith("faq:") and ANNOTATION_KEY.fullmatch(question := view[4:]):
        if question == "home" and target in FAQ_PAGE_TARGETS:
            return "/"
        if target in {"brand", "resources", "section-heading", f"faq:{question}:question", f"faq:{question}:answer"}:
            return "/" if question == "home" else f"/#{question}"
    return None


def valid_annotation_rectangle(match):
    if not match:
        return False
    left, top, right, bottom = map(int, match.groups())
    return 0 <= left < right <= 10000 and 0 <= top < bottom <= 10000


def annotation_region_path(view, target):
    path = annotation_path(view, "brand" if view.startswith("faq:") else "panel-home")
    if target.startswith("space|"):
        return path if valid_annotation_rectangle(ANNOTATION_SPACE.fullmatch(target)) else None
    if not target.startswith("region|"):
        return annotation_path(view, target)
    parts = target[7:].split("|")
    if parts[0].startswith("@") and not valid_annotation_rectangle(ANNOTATION_REGION_RECT.fullmatch(parts.pop(0))):
        return None
    if not 1 <= len(parts) <= 24 or len(set(parts)) != len(parts):
        return None
    for part in parts:
        anchor_view, _, anchor_target = part.partition("/")
        same_scope = (anchor_view.startswith("faq:") if view.startswith("faq:") else anchor_view == view)
        if not same_scope or not annotation_path(anchor_view, anchor_target):
            return None
    return path


