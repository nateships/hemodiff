def crossmatch(unit, patient):
    """Return True if the sample does not clot."""
    sample = mix(unit.cells, patient.plasma)
    return not sample.clots
