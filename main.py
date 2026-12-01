import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from rich import print as rprint  # noqa: E402

from core.bot import bot  # noqa: E402
from core.config import load_token  # noqa: E402
from core.storage import is_restarting  # noqa: E402

if __name__ == "__main__":
    if is_restarting():
        rprint("[bold yellow]Restarting the bot...")
    else:
        rprint("[bold yellow]Starting the bot...")

    bot.run(load_token(), log_handler=None)
