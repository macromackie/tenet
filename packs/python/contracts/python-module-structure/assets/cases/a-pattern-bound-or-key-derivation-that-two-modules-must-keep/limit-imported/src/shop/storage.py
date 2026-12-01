"""The storage."""

from sqlalchemy import String

from shop.limits import MAX_TITLE_LENGTH

TITLE_COLUMN = String(MAX_TITLE_LENGTH)
