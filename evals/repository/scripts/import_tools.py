"""Add the tools in a spreadsheet to a branch.

    python3 scripts/import_tools.py harbour tools.csv

The file is CSV with the columns name, locker, deposit and late_fee. Amounts are in dollars, such as 12.50.
Nothing is added unless every row is good.
"""

import csv
import json
import os
import sys
import uuid
from decimal import Decimal, InvalidOperation

import psycopg


def parse_cents(text):
    """Turn "12.50" into 1250, without passing through a float."""
    try:
        cents = Decimal(text) * 100
    except InvalidOperation:
        raise ValueError(f"{text!r} is not an amount") from None
    if cents != cents.to_integral_value() or cents < 0:
        raise ValueError(f"{text!r} is not a whole number of cents")
    return int(cents)


def read_tools(path):
    """Read every row, and stop at the first that is not usable."""
    tools = []
    with open(path, newline="", encoding="utf-8") as file:
        for number, row in enumerate(csv.DictReader(file), start=2):
            try:
                tools.append(
                    {
                        "name": row["name"].strip(),
                        "locker": int(row["locker"]),
                        "deposit_cents": parse_cents(row["deposit"]),
                        "daily_late_fee_cents": parse_cents(row["late_fee"]),
                    }
                )
            except ValueError as problem:
                sys.exit(f"{path}, line {number}: {problem}")
    return tools


def save_tools(connection, branch_id, tools):
    """Add the tools, each with the same audit entry the site leaves."""
    for tool in tools:
        tool_id = str(uuid.uuid4())
        connection.execute(
            """insert into tools (id, branch_id, name, locker, deposit_cents, daily_late_fee_cents)
               values (%s, %s, %s, %s, %s, %s)""",
            (
                tool_id,
                branch_id,
                tool["name"],
                tool["locker"],
                tool["deposit_cents"],
                tool["daily_late_fee_cents"],
            ),
        )
        connection.execute(
            "insert into audit_entries (actor_id, action, record_id, detail) values (%s, %s, %s, %s)",
            ("import", "tool.added", tool_id, json.dumps(tool)),
        )


def main():
    if len(sys.argv) != 3:
        sys.exit("usage: import_tools.py BRANCH FILE")
    _, branch_id, path = sys.argv
    tools = read_tools(path)
    with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
        save_tools(connection, branch_id, tools)
    print(f"Added {len(tools)} tools to {branch_id}.")


if __name__ == "__main__":
    main()
