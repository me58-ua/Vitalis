from datetime import date, datetime
from zoneinfo import ZoneInfo

from pydantic_core import PydanticCustomError


MINIMUM_ACCOUNT_AGE = 16


def meets_minimum_age(birth_date: date, today: date | None = None) -> bool:
    today = today or datetime.now(ZoneInfo("Europe/Madrid")).date()
    before_birthday = (today.month, today.day) < (birth_date.month, birth_date.day)
    return today.year - birth_date.year - before_birthday >= MINIMUM_ACCOUNT_AGE


def require_minimum_age(birth_date: date) -> date:
    if not meets_minimum_age(birth_date):
        raise PydanticCustomError(
            "minimum_account_age", f"You must be at least {MINIMUM_ACCOUNT_AGE} years old to create an account."
        )
    return birth_date
