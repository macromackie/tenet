def read_shipping_cents(*, weight_grams: int, is_express: bool, country: str) -> int:
    """The shipping price of a parcel."""
    price = 500
    if country == "NL" or country == "BE":
        price = 400
    elif country == "DE":
        price = 450
    elif country == "FR" and weight_grams > 500:
        price = 600
    if weight_grams > 1000:
        price += 200
    if weight_grams > 5000 or is_express:
        price += 300
    if is_express and country != "NL":
        price *= 2
    return price
