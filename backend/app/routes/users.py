from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.schemas.auth import ProfileUpdate
from app.services import auth_service, preference_service

router = APIRouter(prefix="/api/profile", tags=["profile"])


@router.get("")
def get_profile(user: User = Depends(current_user)):
    return auth_service.profile_view(user)


@router.patch("")
def update_profile(body: ProfileUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user = db.merge(user)
    updated = auth_service.update_profile(db, user, body.model_dump(exclude_unset=True))
    return auth_service.profile_view(updated)


@router.get("/preferences")
def get_preferences(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return preference_service.preferences(db, db.merge(user))
