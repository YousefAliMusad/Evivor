from flask import g, request

from .errors import ApiError
from .extensions import db
from .models import ROLE_CAREGIVER, ROLE_ELDER, CaregiverLink, User


def active_link(elder_id: str, caregiver_id: str) -> CaregiverLink | None:
    return CaregiverLink.query.filter_by(
        elder_user_id=elder_id, caregiver_user_id=caregiver_id, removed_at=None
    ).first()


def active_links_for_elder(elder_id: str) -> list[CaregiverLink]:
    return (
        CaregiverLink.query.filter_by(elder_user_id=elder_id, removed_at=None)
        .order_by(CaregiverLink.linked_at.asc())
        .all()
    )


def resolve_elder_for_request() -> User:
    """The elder whose data the current user may read.

    Elders always read their own data. Caregivers must name an elder they are actively linked to;
    unknown and unrelated IDs produce the same 404 so IDs cannot be probed.
    """
    user: User = g.user
    requested = request.args.get("elder_id")
    if user.role == ROLE_ELDER:
        if requested and requested != user.id:
            raise ApiError(404, "elder_not_found", "Elder not found")
        return user
    if user.role == ROLE_CAREGIVER:
        if not requested:
            raise ApiError(400, "elder_id_required", "elder_id query parameter is required")
        if active_link(requested, user.id) is None:
            raise ApiError(404, "elder_not_found", "Elder not found")
        elder = db.session.get(User, requested)
        if elder is None or elder.role != ROLE_ELDER:
            raise ApiError(404, "elder_not_found", "Elder not found")
        return elder
    raise ApiError(403, "forbidden_role", "Unsupported account role")
