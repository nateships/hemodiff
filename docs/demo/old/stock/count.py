from collections import Counter


def count(units):
    """Count the units of each blood group."""
    return Counter(unit.group for unit in units)
