from pydantic import BaseModel


class CommentPosted(BaseModel):
    """A comment was posted. The text stays in the comments table."""

    event_id: str
    user_id: str
    comment_id: str
    character_count: int
    token_count: int
    password_changed_recently: bool
