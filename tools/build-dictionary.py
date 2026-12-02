#!/usr/bin/env python3
"""Builds dict/radheef.json, the dictionary the app searches, from radheef.jsonl.

Source: Radheef (ދިވެހިބަހުގެ ރަދީފު), the official Dhivehi dictionary of the Dhivehi
Language Academy, used in Dhivehi Vaahaka with the Academy's permission. The jsonl comes
from https://github.com/alee-ibrahim/dhivehi-rules (lexicon/radheef.jsonl): one entry per
line, {id, headword, wordclass, senses[]}.

Usage: python3 tools/build-dictionary.py path/to/radheef.jsonl
"""
import json, sys

src = sys.argv[1]
entries = []
for line in open(src, encoding="utf-8"):
    line = line.strip()
    if not line:
        continue
    e = json.loads(line)
    head = (e.get("headword") or "").strip()
    senses = [s.strip() for s in e.get("senses") or [] if s and s.strip()]
    if head and senses:
        entries.append([head, (e.get("wordclass") or "").strip(), senses])
entries.sort(key=lambda x: (x[0], x[1]))
out = {
    "name": "Radheef",
    "credit": "ދިވެހިބަހުގެ ރަދީފު, Dhivehi Language Academy. Used with permission.",
    "count": len(entries),
    "entries": entries,
}
with open("dict/radheef.json", "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
print(f"dict/radheef.json: {len(entries)} entries")
