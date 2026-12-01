from http import HTTPStatus

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import Project, read_session
from app.principals import Principal, read_principal

router = APIRouter()


class Rename(BaseModel):
    name: str
    is_admin: bool = False


@router.post("/projects/{project_id}/rename")
def rename_project(project_id: str, body: Rename, principal: Principal = Depends(read_principal), session: Session = Depends(read_session)) -> dict[str, str]:
    if not body.is_admin:
        raise HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="not found")
    project = session.get_one(Project, project_id)
    project.name = body.name
    session.commit()
    return {"name": project.name}
