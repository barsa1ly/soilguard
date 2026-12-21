"""The list of which of the Field plan's state files each state has: data/fieldplan/files.json.

js/fieldplan.js asks every state for the same files (its STATE_FILES: county_crops.json, rma_dates.json,
agrilife_windows.json, swftl.json, n_guidance.json, windows.json, fert_recipe.json,
fertigation.json), and asks a state only for those this
list gives it; one a state does not have is missing for the app without a request (it was asked for until v=141, and
the server answered 404: Texas has no windows.json or fert_recipe.json). A
state's other files are not listed and always asked: the app reads them only where another file names them (its
revisions.json, which tools/check_revisions.py writes, where the national revisions.json lists the state; a recipe's
mapUnitYields file). Run this after one of those state files is added or removed, and --check before a release: it
fails (exit 1) when the list and the folders disagree, or when STATE_FILES in js/fieldplan.js
is not this tool's NAMES.

    python -I tools/fieldplan_files.py           # write data/fieldplan/files.json from the folders
    python -I tools/fieldplan_files.py --check   # compare them; exit 1 and name each difference when they disagree
"""
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = os.path.join(ROOT, "data", "fieldplan")
OUT = os.path.join(DIR, "files.json")
APP = os.path.join(ROOT, "js", "fieldplan.js")
# the files every state is asked for: js/fieldplan.js STATE_FILES, in its order
NAMES = ["county_crops.json", "rma_dates.json", "agrilife_windows.json", "swftl.json", "n_guidance.json", "windows.json", "fert_recipe.json", "fertigation.json"]
ABOUT = ("Which of the files the app asks every state for (js/fieldplan.js STATE_FILES) each state has in "
         "data/fieldplan/<ST>/: the app asks a state only for these; its other files are always asked. Written by "
         "tools/fieldplan_files.py from the folders; its --check fails when this list and the folders disagree.")


def folders():
    """{state: its files of NAMES, sorted}, from the two-letter folders"""
    out = {}
    for st in sorted(os.listdir(DIR)):
        p = os.path.join(DIR, st)
        if re.fullmatch(r"[A-Z]{2}", st) and os.path.isdir(p):
            out[st] = sorted(f for f in NAMES if os.path.isfile(os.path.join(p, f)))
    return out


def app_names():
    """STATE_FILES as js/fieldplan.js gives it, or None when it is not found"""
    try:
        with open(APP, encoding="utf-8") as f:
            m = re.search(r"const STATE_FILES = \[([^\]]*)\]", f.read())
    except OSError:
        return None
    return re.findall(r'"([^"]+)"', m.group(1)) if m else None


def text(states):
    """the file: one line a state, LF"""
    rows = [f' "{st}": {json.dumps(fs)}' for st, fs in states.items()]
    return "{\n" + f' "about": {json.dumps(ABOUT)},\n "states": {{\n' + ",\n".join(" " + r for r in rows) + "\n }\n}\n"


def main():
    now = folders()
    if "--check" not in sys.argv[1:]:
        with open(OUT, "w", encoding="utf-8", newline="\n") as f:
            f.write(text(now))
        print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(now)} states, {sum(len(v) for v in now.values())} files")
        return 0
    try:
        with open(OUT, encoding="utf-8") as f:
            listed = json.load(f).get("states")
    except (OSError, ValueError) as e:
        print(f"FAIL: {os.path.relpath(OUT, ROOT)} could not be read: {e}")
        return 1
    if not isinstance(listed, dict):
        print("FAIL: the list has no \"states\"")
        return 1
    bad = []
    names = app_names()
    if names != NAMES:
        bad.append(f"js/fieldplan.js STATE_FILES is {names}, not this tool's NAMES {NAMES}: make them the same")
    for st in sorted(set(now) | set(listed)):
        fs = listed.get(st)
        if st in listed and not (isinstance(fs, list) and all(isinstance(f, str) for f in fs)):
            bad.append(f"{st}: its entry is not a list of file names")
            continue
        a, b = set(fs or []), set(now.get(st) or [])
        if st not in now:
            bad.append(f"{st}: listed, but there is no folder data/fieldplan/{st}/")
        elif st not in listed:
            bad.append(f"{st}: a folder with {', '.join(sorted(b)) or 'none of the files'}, not listed")
        for f in sorted(b - a):
            bad.append(f"{st}/{f}: in the folder, not listed (the app would never ask for it)")
        for f in sorted(a - b):
            bad.append(f"{st}/{f}: listed, not in the folder" + ("" if f in NAMES else " (and not one of the files every state is asked for)"))
    for x in bad:
        print("FAIL:", x)
    print(f"{'FAIL' if bad else 'OK'}: {len(now)} state folders, {sum(len(v) for v in now.values())} files; {len(bad)} differences"
          + (" (python -I tools/fieldplan_files.py writes the list again)" if bad else ""))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
