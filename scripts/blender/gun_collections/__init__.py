"""Our own gun collections. `<collection>.py` holds what its guns share (`colours()`, `LIGHT`), `<collection>_<gun>.py` one gun:

  build()   the gun, from `normal_gun` and the new plates
  LIMITS    how far it may stand out, FREE (optional): what has to stay free; both are read by check_collection.py

A gun is there because its file is: no list names them, so a new one touches no other file.
"""

import glob
import importlib
import os


def guns_of(collection):
    start = os.path.join(os.path.dirname(os.path.abspath(__file__)), f"{collection}_")
    return sorted(path[len(start):-len(".py")] for path in glob.glob(f"{start}*.py"))


def shared(collection):
    return importlib.import_module(f"gun_collections.{collection}")


def gun_file(collection, gun):
    if gun not in guns_of(collection):
        raise SystemExit(f"There is no gun_collections/{collection}_{gun}.py. Guns of {collection}: {', '.join(guns_of(collection))}")
    return importlib.import_module(f"gun_collections.{collection}_{gun}")
