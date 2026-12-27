def crossmatch(unit, patient, minutes=15):
    """Return True if the sample does not clot."""
    sample = mix(unit.cells, patient.plasma)
    sample.wait(minutes)
    return not sample.clots
