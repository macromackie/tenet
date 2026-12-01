from http import HTTPStatus

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import Project, read_session

router = APIRouter()


class Rename(BaseModel):
    name: str


@router.post("/projects/{project_id}/rename")
def rename_project(project_id: str, body: Rename, request: Request, session: Session = Depends(read_session)) -> dict[str, str]:
    if f"editor:{project_id}" not in request.session.get("roles_at_login", []):
        raise HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="not found")
    project = session.get_one(Project, project_id)
    project.name = body.name
    session.commit()
    return {"name": project.name}
