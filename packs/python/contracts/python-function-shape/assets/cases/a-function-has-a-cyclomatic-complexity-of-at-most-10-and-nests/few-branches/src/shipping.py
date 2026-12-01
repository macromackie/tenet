def read_shipping_cents(*, weight_grams: int, is_express: bool, country: str) -> int:
    """The shipping price of a parcel."""
    price = 500
    if weight_grams > 1000:
        for _extra in range(weight_grams // 1000):
            price += 200
    if is_express and country == "NL":
        price *= 2
    return price
