from __future__ import annotations

from collections.abc import Iterable, Mapping


def normalize_skill_name(value: str) -> str:
    return " ".join(value.split()).casefold()


DEFAULT_SKILL_ALIAS_GROUPS: dict[str, tuple[str, ...]] = {
    "PostgreSQL": ("postgres",),
    "JavaScript": ("js",),
    "TypeScript": ("ts",),
    "Node.js": ("node", "nodejs"),
    "React": ("reactjs", "react.js"),
    "Kubernetes": ("k8s",),
    "Go": ("golang",),
    "C#": ("csharp", "c sharp"),
    "C++": ("cpp", "cplusplus"),
    ".NET": ("dotnet",),
    "Vue.js": ("vue", "vuejs"),
    "AWS": ("amazon web services",),
    "GCP": ("google cloud platform",),
    "Azure": ("microsoft azure",),
}

PROSE_AMBIGUOUS_TERMS: frozenset[str] = frozenset({"go", "node", "react"})


class SkillNormalizer:
    """Resolves skill names and aliases to canonical comparison keys.

    Matching is exact after whitespace normalization, case folding, and alias
    lookup. There is no substring or fuzzy matching. Alias groups are data
    (``DEFAULT_SKILL_ALIAS_GROUPS``) and can be replaced through ``groups`` or
    extended through ``with_extra_aliases``. Conflicting mappings are rejected.
    """

    def __init__(self, groups: Mapping[str, Iterable[str]] | None = None) -> None:
        source = DEFAULT_SKILL_ALIAS_GROUPS if groups is None else groups
        lookup: dict[str, str] = {}
        display: dict[str, str] = {}
        for canonical, aliases in source.items():
            canonical_clean = canonical.strip() if isinstance(canonical, str) else ""
            canonical_key = normalize_skill_name(canonical_clean)
            if not canonical_key:
                raise ValueError("Canonical skill names must not be blank")
            existing_display = display.get(canonical_key)
            if existing_display is not None and existing_display != canonical_clean:
                raise ValueError(
                    f"Duplicate canonical skill key {canonical_key!r}: "
                    f"{existing_display!r} and {canonical_clean!r}"
                )
            display[canonical_key] = canonical_clean
            for term in (canonical_clean, *aliases):
                term_clean = term.strip() if isinstance(term, str) else ""
                term_key = normalize_skill_name(term_clean)
                if not term_key:
                    raise ValueError("Skill alias terms must not be blank")
                existing_key = lookup.get(term_key)
                if existing_key is not None and existing_key != canonical_key:
                    raise ValueError(
                        f"Skill alias conflict: {term_clean!r} maps to both "
                        f"{display[existing_key]!r} and {canonical_clean!r}"
                    )
                lookup[term_key] = canonical_key
        self._lookup = lookup
        self._display = display
        self._terms_by_key = self._build_terms(lookup)

    @staticmethod
    def _build_terms(lookup: Mapping[str, str]) -> dict[str, tuple[str, ...]]:
        grouped: dict[str, list[str]] = {}
        for term, key in lookup.items():
            grouped.setdefault(key, []).append(term)
        return {
            key: tuple(sorted(terms, key=lambda term: (-len(term), term)))
            for key, terms in grouped.items()
        }

    @classmethod
    def _from_state(
        cls,
        lookup: dict[str, str],
        display: dict[str, str],
    ) -> SkillNormalizer:
        instance = cls.__new__(cls)
        instance._lookup = lookup
        instance._display = display
        instance._terms_by_key = cls._build_terms(lookup)
        return instance

    @classmethod
    def with_extra_aliases(
        cls,
        extra_aliases: Mapping[str, str] | None = None,
    ) -> SkillNormalizer:
        return cls()._extended_with_aliases(extra_aliases)

    def _extended_with_aliases(
        self,
        extra_aliases: Mapping[str, str] | None,
    ) -> SkillNormalizer:
        if not extra_aliases:
            return self
        entries: list[tuple[str, str, str, str]] = []
        raw_targets: dict[str, str] = {}
        for raw_alias, raw_canonical in extra_aliases.items():
            if not isinstance(raw_alias, str) or not isinstance(raw_canonical, str):
                raise ValueError("Skill aliases and canonical names must be strings")
            alias_key = normalize_skill_name(raw_alias)
            canonical_clean = raw_canonical.strip()
            target_key = normalize_skill_name(canonical_clean)
            if not alias_key or not target_key:
                raise ValueError("Skill aliases and canonical names must not be blank")
            if alias_key in raw_targets:
                raise ValueError(f"Duplicate skill alias key: {alias_key!r}")
            raw_targets[alias_key] = target_key
            entries.append((alias_key, raw_alias, canonical_clean, target_key))

        lookup = dict(self._lookup)
        display = dict(self._display)
        for alias_key, raw_alias, canonical_clean, raw_target_key in entries:
            if (
                raw_target_key in raw_targets
                and raw_targets[raw_target_key] != raw_target_key
            ):
                raise ValueError(
                    f"Skill alias target {canonical_clean!r} for {raw_alias!r} "
                    "must be a canonical skill name, not another alias"
                )
            target_key = lookup.get(raw_target_key, raw_target_key)
            existing_target = lookup.get(alias_key)
            if existing_target is not None and existing_target != target_key:
                raise ValueError(
                    f"Skill alias conflict: {raw_alias!r} maps to both "
                    f"{display.get(existing_target, existing_target)!r} and "
                    f"{display.get(target_key, canonical_clean)!r}"
                )
            if target_key not in display:
                display[target_key] = canonical_clean
            lookup.setdefault(target_key, target_key)
            lookup[alias_key] = target_key
        return type(self)._from_state(lookup, display)

    def canonical_key(self, name: str) -> str:
        normalized = normalize_skill_name(name)
        return self._lookup.get(normalized, normalized)

    def canonical_name(self, name: str) -> str:
        key = self.canonical_key(name)
        return self._display.get(key, " ".join(name.split()))

    def terms_for_key(self, key: str) -> tuple[str, ...]:
        if not key:
            return ()
        return self._terms_by_key.get(key, (key,))

    def prose_safe_terms_for_key(self, key: str) -> tuple[str, ...]:
        return tuple(
            term
            for term in self.terms_for_key(key)
            if len(term) >= 2 and term not in PROSE_AMBIGUOUS_TERMS
        )


DEFAULT_SKILL_NORMALIZER = SkillNormalizer()
