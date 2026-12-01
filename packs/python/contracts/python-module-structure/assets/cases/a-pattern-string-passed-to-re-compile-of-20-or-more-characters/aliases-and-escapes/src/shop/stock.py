"""Stock."""

from re import compile as build

SKU = build("^[A-Z]{2}-\\d{4}-[a-z]{3}$")
