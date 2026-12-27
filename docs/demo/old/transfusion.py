"""Match a donor unit to a patient."""

ANTIGENS = {"O": "", "A": "A", "B": "B", "AB": "AB"}


def can_receive(patient, donor):
    """Return True if the red cells are safe."""
    return ANTIGENS[donor] in ANTIGENS[patient]


def pick_unit(patient, units):
    """Return the first safe unit."""
    for unit in units:
        if can_receive(patient.group, unit.group):
            return unit
    return None


def log_unit(unit):
    print("unit", unit.id)
    print("group", unit.group)
    print("volume", unit.volume)


def release(patient, units):
    unit = pick_unit(patient, units)
    log_unit(unit)
    return unit


def days_left(unit, today):
    """Return the days until the unit expires."""
    return (unit.expires - today).days


def shelf(units, today):
    """Return the units, the oldest first."""
    return sorted(units, key=lambda u: days_left(u, today))
