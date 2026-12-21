"""python3 test_split_reads.py (needs pysam)"""
import array
import sys
from pathlib import Path

import pysam

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from split_reads import pieces, split

assert pieces("AACATGTTTCATGC", "CATG", "after", 1) == [(0, 6), (6, 13), (13, 14)]
assert pieces("AACATGTTTCATGC", "CATG", "before", 1) == [(0, 2), (2, 9), (9, 14)]
assert pieces("AACATGTTTCATGC", "CATG", "after", 2) == [(0, 6), (6, 13)]
assert pieces("AAAACATG", "CATG", "after", 1) == [(0, 8)]
assert pieces("", "CATG", "after", 1) == []

read = pysam.AlignedSegment()
read.query_name, read.flag = "r", 4
read.query_sequence = "AACATGTT"
read.query_qualities = array.array("B", range(8))
# stride 5; bases start in blocks 0, 2, 3, 4, 6, 7, 8, 11; 13 blocks from sample 100, then 2 samples left over
read.set_tag("mv", array.array("b", [5, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 0, 1, 0]))
read.set_tag("ts", 100)
read.set_tag("ns", 167)

first, second = split(read, "CATG", "after", 1)
assert (first.query_name, first.query_sequence) == ("r:0:6", "AACATG")
assert (second.query_name, second.query_sequence) == ("r:6:8", "TT")
assert list(second.query_qualities) == [6, 7]
assert [first.get_tag(t) for t in ("pi", "sp", "ns", "ts")] == ["r", 100, 40, 0]
assert [second.get_tag(t) for t in ("pi", "sp", "ns", "ts")] == ["r", 140, 27, 0]
assert not first.has_tag("mv")
assert split(read, "GGGG", "after", 1) == [read] and read.has_tag("mv")
print("ok")
