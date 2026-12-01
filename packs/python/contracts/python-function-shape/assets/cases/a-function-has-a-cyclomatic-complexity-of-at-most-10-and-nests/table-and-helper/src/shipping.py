EXPRESS_FACTORS = {"NL": 2}


def read_shipping_cents(*, weight_grams: int, is_express: bool, country: str) -> int:
    """The shipping price of a parcel."""

    def read_extra_cents() -> int:
        if weight_grams > 1000:
            return 200 * (weight_grams // 1000)
        return 0

    def read_factor() -> int:
        if is_express:
            return EXPRESS_FACTORS.get(country, 1)
        return 1

    return (500 + read_extra_cents()) * read_factor()
