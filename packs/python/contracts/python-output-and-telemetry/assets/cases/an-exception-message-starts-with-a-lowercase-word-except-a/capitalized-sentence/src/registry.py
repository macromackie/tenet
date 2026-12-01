"""Look up plugins by name."""


def find_plugin(*, plugins: dict[str, object], name: str) -> object:
    """Return the plugin called name."""
    if name not in plugins:
        raise KeyError(f"Cannot find plugin {name!r}")
    return plugins[name]
