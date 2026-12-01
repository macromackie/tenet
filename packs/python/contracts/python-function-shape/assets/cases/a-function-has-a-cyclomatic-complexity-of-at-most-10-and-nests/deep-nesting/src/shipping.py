from pathlib import Path


def count_heavy_express(*, batches: list[list[dict[str, int]]], log: Path) -> int:
    """Count the heavy express parcels of some batches, and log each one."""
    count = 0
    for batch in batches:
        if batch:
            for parcel in batch:
                with log.open("a", encoding="utf-8") as handle:
                    if parcel["weight_grams"] > 1000:
                        count += 1
                        handle.write(f"{parcel}\n")
    return count
