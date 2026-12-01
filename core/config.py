"""Constants and settings."""
import json
from pathlib import Path

# the folder that contains main.py (works no matter where you run python from)
BASE_DIR = Path(__file__).resolve().parent.parent

MAIN_CHANNEL = 1568218803970514975   # welcome messages + "DONE!" after restart (fallback)
GREET_CHANNEL = 1568218739294478366  # not used yet


def load_token(key: str = "dis1") -> str:
    with open(BASE_DIR / "apikeys.json", "r", encoding="utf-8") as f:
        return json.load(f)[key]
