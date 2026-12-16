"""The names the map draws over the Satellite base (js/maplabels.js): towns, cities and counties, from the app's own
place list, so the names need no server and read the same on every base.

Input: data/places.txt (tools/build_places.py; U.S. Census Bureau 2020 Gazetteer, 2024 population estimates).

Writes (one name a line, most people first):
  data/names/<ST>.txt   every place and county of the state: "name|lat|lon|kind|people"
  data/names/US.txt     the places of 50,000 people or more in all the states: "name|ST|lat|lon|kind|people",
                        read only when more than four states are chosen, and drawn before a state's own file is read
                        (at zoom 7 or more where the map shows the state); always written from every state
kind as in data/places.txt: c = city, w = town, v = village, b = borough, p = unincorporated place (CDP),
k = county, t = New England town.

Run: python -I tools/build_names.py [ST ...]   (no states: every state in data/places.txt; US.txt always all)
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "places.txt"
OUT = ROOT / "data" / "names"
BIG = 50000  # US.txt: the places drawn at the zooms that show a whole state or more


def write(path, lines):
    path.write_text("".join(x + "\n" for x in lines), encoding="utf-8", newline="\n")


def main(states):
    rows = []
    for line in SRC.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        name, st, lat, lon, kind, people = line.split("|")
        rows.append((name, st, lat, lon, kind, int(people or 0)))
    rows.sort(key=lambda r: (-r[5], r[1], r[0]))
    OUT.mkdir(exist_ok=True)
    by = {}
    for r in rows:
        if not states or r[1] in states:
            by.setdefault(r[1], []).append(r)
    for st, rs in sorted(by.items()):
        write(OUT / f"{st}.txt", [f"{n}|{lat}|{lon}|{k}|{p}" for n, _, lat, lon, k, p in rs])
    big = [r for r in rows if r[4] != "k" and r[5] >= BIG]
    write(OUT / "US.txt", [f"{n}|{st}|{lat}|{lon}|{k}|{p}" for n, st, lat, lon, k, p in big])
    print(f"{len(by)} state files, {sum(map(len, by.values()))} names; US.txt: {len(big)} places of {BIG:,} people or more")


if __name__ == "__main__":
    main({a.upper() for a in sys.argv[1:]})
