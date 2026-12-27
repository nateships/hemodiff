from datetime import timedelta

REST = timedelta(days=56)


def can_donate(donor, today):
    """Return True if the donor had time to recover."""
    return donor.last_visit + REST <= today
