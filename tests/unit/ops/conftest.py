import pytest


@pytest.fixture()
def registry_sandbox():
    """Isoliert die globale Job-Registry für Tests."""
    from mi import jobs as mjobs

    saved = dict(mjobs.REGISTRY)
    mjobs.REGISTRY.clear()
    yield mjobs.REGISTRY
    mjobs.REGISTRY.clear()
    mjobs.REGISTRY.update(saved)


@pytest.fixture()
def fresh_breakers(engine):
    from mi.ops import circuit

    circuit.reset_registry()
    yield circuit
    circuit.reset_registry()
