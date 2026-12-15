"""Compatibility hook for the pinned Workstation router and release verifier."""


def mark_model(body, name):
    """Leave user, system and tool messages untouched across model switches.

    The router already selects the physical route and records its model outside
    the conversation. Older release bundles still import this hook by name.
    """
    return None
