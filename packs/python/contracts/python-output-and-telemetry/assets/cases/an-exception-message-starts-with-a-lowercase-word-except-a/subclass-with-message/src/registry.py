"""Look up plugins by name."""


class PluginError(LookupError):
    """A plugin cannot be found."""

    def __init__(self, *, name: str) -> None:
        super().__init__(
            "cannot find plugin "
            f"{name!r}"
        )


def find_plugin(*, plugins: dict[str, object], name: str) -> object:
    """Return the plugin called name."""
    if name not in plugins:
        raise PluginError(name=name)
    return plugins[name]


def load_plugin(*, module_name: str) -> None:
    """Check that the module can be imported by Python."""
    if "." in module_name:
        raise ValueError(f"{module_name} is not a top-level module")
    if module_name == "python":
        raise ValueError("Python cannot import itself as a plugin")
