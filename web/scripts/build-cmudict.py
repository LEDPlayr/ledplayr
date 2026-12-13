"""Build web/static/cmudict/cmudict.txt.gz from CMUdict, for lip sync (docs/internals/LipSync.md).

    python3 scripts/build-cmudict.py /path/to/standard_dictionary

xLights ships CMUdict as dictionaries/standard_dictionary. Each word keeps only its mouth
shapes, because that's all lip sync needs, and it keeps the file small. The shapes must
match SHAPE_OF and VOWELS in src/lib/lipSync.ts: rebuild this file if they change.

Each line is a word, then its shapes:
- The word starts with how many of its first letters are the same as the word before's,
  0 to 9, followed by the rest of it. So BAKER after BAKE is "4R".
- Each shape is a letter: a AI, e E, o O, u U, w WQ, m MBP, f FV, l L, t etc. An upper
  case letter is a shape that's held, because it has a vowel in it.
"""

import gzip
import sys

SHAPE_OF = {
    "AA": "a", "AE": "a", "AH": "a", "AO": "o", "AW": "o", "AY": "a", "B": "m", "CH": "t",
    "D": "t", "DH": "t", "EH": "e", "ER": "e", "EY": "e", "F": "f", "G": "t", "HH": "t",
    "IH": "a", "IY": "e", "JH": "t", "K": "t", "L": "l", "M": "m", "N": "t", "NG": "t",
    "OW": "o", "OY": "w", "P": "m", "R": "t", "S": "t", "SH": "t", "T": "t", "TH": "t",
    "UH": "u", "UW": "u", "V": "f", "W": "w", "Y": "t", "Z": "t", "ZH": "t",
}
VOWELS = {"AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"}


def shapes(sounds):
    merged = []
    for sound in sounds:
        sound = sound.rstrip("012")
        shape, held = SHAPE_OF[sound], sound in VOWELS
        if merged and merged[-1][0] == shape:
            merged[-1][1] |= held
        else:
            merged.append([shape, held])
    return "".join(s.upper() if held else s for s, held in merged)


entries = {}
with open(sys.argv[1], encoding="latin-1") as f:
    for line in f:
        parts = line.split()
        if not parts or not parts[0][0].isalpha() or "(" in parts[0]:
            continue
        entries.setdefault(parts[0], shapes(parts[1:]))

lines, previous = [], ""
for word in sorted(entries):
    same = 0
    while same < min(9, len(word), len(previous)) and word[same] == previous[same]:
        same += 1
    lines.append(f"{same}{word[same:]} {entries[word]}")
    previous = word

with open("static/cmudict/cmudict.txt.gz", "wb") as out:
    out.write(gzip.compress(("\n".join(lines) + "\n").encode(), 9, mtime=0))
print(len(lines), "words")
