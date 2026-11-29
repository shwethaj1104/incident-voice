import pytest
from pydantic import ValidationError
from apps.shared.contracts import DraftInput, Faults


@pytest.mark.parametrize("metal,purity", [("gold", "24K"), ("gold", "22K"), ("silver", "999"), ("silver", "925")])
def test_valid_metals(metal, purity):
    assert DraftInput(metal=metal, purity=purity, product="bar", weight=100, quantity=1000).weight == 100


@pytest.mark.parametrize(
    "values",
    [
        {"metal": "silver", "purity": "24K"},
        {"metal": "gold", "purity": "999"},
        {"weight": 0},
        {"weight": 101},
        {"weight": 1.2},
        {"weight": True},
        {"quantity": 0},
        {"quantity": 1001},
        {"quantity": 2.5},
        {"product": "necklace"},
        {"price": 100},
    ],
)
def test_invalid_drafts(values):
    with pytest.raises(ValidationError):
        DraftInput(**({"metal": "gold", "purity": "24K", "product": "bar", "weight": 10, "quantity": 1} | values))


@pytest.mark.parametrize(
    "values",
    [{"delay_ms": -1}, {"delay_ms": 5001}, {"error_rate": 101}, {"traffic": "unbounded"}, {"release": "arbitrary"}],
)
def test_faults_are_bounded(values):
    with pytest.raises(ValidationError):
        Faults(**values)
