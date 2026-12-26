from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.schemas.auth import EvalTokenRequest
from app.security.rate_limit import limiter
from app.services import auth_service
from app.services.errors import TwiggyError

router = APIRouter(tags=["evaluation"])


@router.post("/api/eval/token", dependencies=[Depends(limiter("eval", 120))])
def eval_token(body: EvalTokenRequest, db: Session = Depends(get_db)):
    """Challenge contract: create a FRESH isolated user with this profile and return its bearer token.
    The token works for REST and as the MCP bearer token at /mcp."""
    if not get_settings().enable_eval_endpoint:
        raise TwiggyError("UNAUTHORIZED", "Evaluation endpoint is disabled.")
    token = auth_service.create_eval_user(db, diet=body.diet, allergens=body.allergens, city=body.city,
                                          budget=body.budget)
    return {"token": token}
