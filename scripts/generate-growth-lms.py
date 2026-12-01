"""Generate growth-lms.js from pinned WHO reference tables using Python 3."""

import csv
import io
import subprocess
import sys
from decimal import Decimal
from itertools import pairwise

SOURCES = {
    "anthro": "b776d8a12b1c97369c748b561159fd2ec4f4db58",
    "anthroplus": "7cfcdb39026e9a55de55732bc3cf14c82261bcf7",
}
TABLES = {
    "weight2006": ("anthro", "weianthro", 0, 1826),
    "height2006": ("anthro", "lenanthro", 0, 1826),
    "bmi2006": ("anthro", "bmianthro", 0, 1826),
    "weightForLength": ("anthro", "wflanthro", 450, 1100),
    "weightForHeight": ("anthro", "wfhanthro", 650, 1200),
    "weight2007": ("anthroplus", "wfawho2007", 60, 121),
    "height2007": ("anthroplus", "hfawho2007", 60, 229),
    "bmi2007": ("anthroplus", "bfawho2007", 60, 229),
}


def read_table(package, name):
    url = (
        f"https://raw.githubusercontent.com/WorldHealthOrganization/{package}/"
        f"{SOURCES[package]}/data-raw/growthstandards/{name}.txt"
    )
    table = subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--location", url], text=True)
    return list(csv.DictReader(io.StringIO(table), delimiter="\t"))


def encode_column(rows, key):
    scaled = [Decimal(row[key]) * 100_000 for row in rows]
    values = [int(value) for value in scaled]
    if values != scaled:
        raise ValueError(f"Unexpected precision in the {key.upper()} column")
    deltas = [values[0], *(after - before for before, after in pairwise(values))]
    return deltas if any(deltas[1:]) else deltas[:1]


def generate(output):
    print("""/*
 * WHO Child Growth Standards (2006) and WHO growth reference (2007).
 * LMS data from WHO's anthro and anthroplus packages, repacked for Centrebook.
 * SPDX-License-Identifier: GPL-3.0-only
 * See assets/who-growth-gpl-3.0.txt and scripts/generate-growth-lms.py for sources.
 * Generated data. Each L, M, or S column starts with its value times 100,000,
 * followed by integer differences. Single-value columns are constant.
 */
globalThis.CentrebookGrowthLms = {""", file=output)
    for name, (package, filename, start, end) in TABLES.items():
        rows = read_table(package, filename)
        print(f"  {name}: {{ start: {start}, end: {end},", file=output)
        for sex, code in (("male", "1"), ("female", "2")):
            selected = [row for row in rows if row["sex"] == code]
            coordinate = "height" if "height" in selected[0] else "length" if "length" in selected[0] else "age"
            multiplier = 1 if coordinate == "age" else 10
            indices = [int(Decimal(row[coordinate]) * multiplier) for row in selected]
            if indices != list(range(start, end + 1)):
                raise ValueError(f"Unexpected indices in {filename} for {sex}")
            print(f"    {sex}: [", file=output)
            for key in ("l", "m", "s"):
                values = encode_column(selected, key)
                print("      [", file=output)
                for index in range(0, len(values), 24):
                    print("        " + ",".join(map(str, values[index:index + 24])) + ",", file=output)
                print("      ],", file=output)
            print("    ],", file=output)
        print("  },", file=output)
    print("};", file=output)


if __name__ == "__main__":
    generate(sys.stdout)
