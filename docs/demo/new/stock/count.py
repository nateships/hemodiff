from collections import Counter


def count(units, today):
    """Count the fresh units of each blood group."""
    return Counter(unit.group for unit in units if unit.expires > today)
