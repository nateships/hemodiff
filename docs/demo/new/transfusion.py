"""Match a donor unit to a patient."""

ANTIGENS = {"O": "", "A": "A", "B": "B", "AB": "AB"}


def can_receive(patient, donor):
    """Return True if the red cells are safe."""
    return set(ANTIGENS[donor]) <= set(ANTIGENS[patient])


def pick_unit(patient, units):
    """Return the safe unit that expires first."""
    units = sorted(units, key=lambda u: u.expires)
    for unit in units:
        if unit.expired:
            continue
        if can_receive(patient.group, unit.group):
            return unit
    return None


def release(patient, units):
    unit = pick_unit(patient, units)
    if unit is None:
        raise NoSafeUnit(patient.group)
    return unit


def days_left(unit, today):
    """Return the days until the unit expires."""
    return (unit.expires - today).days


def shelf(units, today):
    """Return the units, the oldest first."""
    return sorted(units, key=lambda u: days_left(u, today))
