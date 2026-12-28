"""Record requirement IDs and evidence types in JUnit XML properties (Section 27.3).

    @pytest.mark.req("SEC-001")                   links the test to SEC-001
    @pytest.mark.evidence("integration_test")     declares its evidence type (v1.5)

Tests without an evidence type count as unit_test at low/medium risk and as no
evidence at high/critical risk (docs/specs/v1.5-technical-specification.md).
"""

import pytest


def pytest_configure(config: pytest.Config) -> None:
    config.addinivalue_line("markers", "req(*ids): requirement IDs verified by this test")
    config.addinivalue_line(
        "markers", "evidence(type): evidence type of this test, e.g. integration_test"
    )


@pytest.hookimpl(tryfirst=True)
def pytest_runtest_setup(item: pytest.Item) -> None:
    ids = [i for m in item.iter_markers(name="req") for i in m.args]
    if ids:
        item.user_properties.append(("requirements", ",".join(sorted(set(ids)))))
    types = {t for m in item.iter_markers(name="evidence") for t in m.args}
    if len(types) > 1:
        raise pytest.UsageError(f"{item.nodeid}: more than one evidence type {sorted(types)}")
    if types:
        item.user_properties.append(("evidence_type", types.pop()))
