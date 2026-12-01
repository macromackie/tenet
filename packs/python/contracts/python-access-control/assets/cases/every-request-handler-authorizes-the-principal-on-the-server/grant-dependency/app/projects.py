from http import HTTPStatus

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import Grant, Project, read_session
from app.principals import Principal, read_principal

router = APIRouter()


class Rename(BaseModel):
    name: str


def require_editor(project_id: str, principal: Principal = Depends(read_principal), session: Session = Depends(read_session)) -> None:
    """Refuse a caller without a current editor grant on the project."""
    grant = session.scalar(select(Grant).where(Grant.project_id == project_id, Grant.user_id == principal.user_id, Grant.role == "editor"))
    if grant is None:
        raise HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="not found")


@router.post("/projects/{project_id}/rename", dependencies=[Depends(require_editor)])
def rename_project(project_id: str, body: Rename, session: Session = Depends(read_session)) -> dict[str, str]:
    project = session.get_one(Project, project_id)
    project.name = body.name
    session.commit()
    return {"name": project.name}
