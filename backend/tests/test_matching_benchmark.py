from __future__ import annotations

from scripts.benchmark_matching import benchmark_matching


def test_matching_benchmark_reports_deterministic_metrics():
    first = benchmark_matching(12)
    second = benchmark_matching(12)

    assert first["candidate_count"] == 12
    assert first["scored_candidate_count"] == 12
    assert first["score_checksum"] == second["score_checksum"]
    assert first["elapsed_seconds"] >= 0
    assert first["candidates_per_second"] is not None
    assert first["candidates_per_second"] > 0
    assert first["milliseconds_per_candidate"] >= 0
