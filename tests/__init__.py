# Lets `python -m unittest tests.test_ledger` find helpers.py, as `discover -s tests` does.
import sys
from pathlib import Path

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
