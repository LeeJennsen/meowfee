"""meowfee — a private app for two."""

__version__ = "1.5.0"


def main() -> None:
    from .cli import main as run

    run()
