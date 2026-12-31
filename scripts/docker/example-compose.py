#!/usr/bin/env python3
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 IceSignal contributors
"""Writes examples/docker-compose.yml from docker-compose.yml.

Each release attaches the example for people who don't clone the repository, so
it has to work as a single file. It differs from docker-compose.yml in this:
- what the services take from docker-compose.base.yml is written out;
- it only pulls images, so there are no `build` sections;
- it reads .env, not .env.prod;
- comments outside the values are left out.

Run it from anywhere after changing either file. With --check it writes
nothing, and fails if the example is out of date. Needs PyYAML.
"""

import difflib
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "docker-compose.yml"
EXAMPLE = ROOT / "examples" / "docker-compose.yml"
HEADER = """\
# Runs IceSignal with one container per service. Put your settings in a file
# named .env next to this one.
#
# In IceSignal's repository, scripts/docker/example-compose.py writes this file
# from docker-compose.yml. Make changes there.
"""


class Dumper(yaml.SafeDumper):
    def ignore_aliases(self, data):
        return True


def text(dumper, value):
    style = "|" if "\n" in value else None
    return dumper.represent_scalar("tag:yaml.org,2002:str", value, style=style)


Dumper.add_representer(str, text)


def dependencies(value):
    if isinstance(value, list):
        return {name: {"condition": "service_started"} for name in value}
    return value


def merge(base, own, where):
    """What Compose's `extends` does, for the keys these files use."""
    merged = dict(base)
    for key, value in own.items():
        old = merged.get(key)
        at = f"{where}.{key}"
        if old is None or key in ("command", "image", "restart"):
            merged[key] = value
        elif key == "depends_on":
            merged[key] = {**dependencies(old), **dependencies(value)}
        elif key == "environment":
            variables = {line.split("=", 1)[0]: line for line in old + value}
            merged[key] = list(variables.values())
        elif isinstance(old, dict) and isinstance(value, dict):
            merged[key] = merge(old, value, at)
        elif isinstance(old, (dict, list)) or isinstance(value, (dict, list)):
            sys.exit(f"{at}: this script doesn't know how to merge it yet")
        else:
            merged[key] = value
    return merged


def service(name, own):
    own = dict(own)
    extends = own.pop("extends", None)
    if extends:
        files = yaml.safe_load((SOURCE.parent / extends["file"]).read_text())
        base = files["services"][extends["service"]]
        if "extends" in base:
            sys.exit(f"{name}: extending a service that extends isn't supported")
        own = merge(base, own, name)
    own.pop("build", None)
    if "env_file" in own:
        own["env_file"] = [f for f in own["env_file"] if f["path"] != "./.env.prod"]
    return own


def example():
    source = yaml.safe_load(SOURCE.read_text())
    result = {
        "name": source["name"],
        "services": {n: service(n, s) for n, s in source["services"].items()},
        "volumes": source["volumes"],
        "networks": source["networks"],
    }
    return HEADER + yaml.dump(result, Dumper=Dumper, sort_keys=False, width=1000)


def main():
    wanted = example()
    if sys.argv[1:] == ["--check"]:
        found = EXAMPLE.read_text()
        if found == wanted:
            print("examples/docker-compose.yml is up to date")
            return
        sys.stdout.writelines(
            difflib.unified_diff(
                found.splitlines(True), wanted.splitlines(True), "committed", "expected"
            )
        )
        sys.exit("Run scripts/docker/example-compose.py and commit the result.")
    if sys.argv[1:]:
        sys.exit("usage: example-compose.py [--check]")
    EXAMPLE.write_text(wanted)


if __name__ == "__main__":
    main()
