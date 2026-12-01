"""Look up plugins by name."""


class PluginError(Exception):
    """A plugin cannot be used."""


def find_plugin(*, plugins: dict[str, object], name: str) -> object:
    """Return the plugin called name."""
    if name not in plugins:
        message = "The plugin {!r} is not registered".format(name)
        raise PluginError(message)
    return plugins[name]
