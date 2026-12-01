import math
from fractions import Fraction

from app.tax import vat_cents

SPECIFIED_RATE = Fraction(21, 100)


def test_vat_is_21_percent() -> None:
    assert vat_cents(net_cents=1000) == math.floor(1000 * SPECIFIED_RATE)
