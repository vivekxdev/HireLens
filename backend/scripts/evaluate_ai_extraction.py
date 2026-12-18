from __future__ import annotations

import json
import sys

from app.ai.evaluation import run_live_evaluation
from app.ai.providers import (
    active_provider_key_name,
    is_ai_provider_configured,
)
from app.ai.errors import AIClientConfigurationError
from app.core.config import get_settings


def main() -> int:
    settings = get_settings()
    try:
        key_name = active_provider_key_name(settings)
    except AIClientConfigurationError:
        print(
            "AI_PROVIDER must be set to gemini or openai to run the live evaluation.",
            file=sys.stderr,
        )
        return 2
    if not is_ai_provider_configured(settings):
        print(
            f"{key_name} is required to run the live synthetic evaluation.",
            file=sys.stderr,
        )
        return 2
    summary = run_live_evaluation(settings)
    print(json.dumps(summary, indent=2))
    return 0 if summary["failed_cases"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
