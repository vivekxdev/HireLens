from __future__ import annotations


class AIClientConfigurationError(Exception):
    pass


class AIProviderRetryableError(Exception):
    def __init__(self, category: str) -> None:
        self.category = category
        super().__init__(category)


class AIProviderPermanentError(Exception):
    def __init__(self, category: str) -> None:
        self.category = category
        super().__init__(category)
