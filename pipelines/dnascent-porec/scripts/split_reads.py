#!/usr/bin/env python3
"""Split Dorado reads at a restriction motif so that DNAscent can still find each piece's raw signal.

Each piece is named <read>:<start>:<end> (0-based bases in the read) and gets the tags DNAscent uses
to cut the raw signal: pi (the original read), sp (first sample), ns (number of samples) and ts (0).
Reads without the motif pass through unchanged.
"""
import argparse
import copy
import re
from itertools import compress, count

import pysam

# These describe the whole read, so they are wrong for a piece.
WHOLE_READ_TAGS = ("mv", "MM", "ML", "MN", "pt")


def pieces(seq, motif, point, min_length):
    """(start, end) of each piece, cut before or after every motif."""
    offset = len(motif) if point == "after" else 0
    cuts = [m.start() + offset for m in re.finditer(f"(?={re.escape(motif)})", seq)]
    edges = sorted({0, *cuts, len(seq)})
    return [(a, b) for a, b in zip(edges, edges[1:]) if b - a >= min_length]


def split(read, motif, point, min_length):
    seq = read.query_sequence or ""
    parts = pieces(seq, motif, point, min_length)
    if parts == [(0, len(seq))]:
        return [read]
    if not parts:
        return []
    if not read.has_tag("mv"):
        raise SystemExit(f"{read.query_name} has no move table: basecall with --emit-moves.")
    # mv is the stride, then one 0/1 per stride of signal from sample ts on; each 1 starts a base.
    stride, *moves = read.get_tag("mv")
    starts = [read.get_tag("ts") + stride * i for i in compress(count(), moves)]
    if len(starts) != len(seq):
        raise SystemExit(f"{read.query_name}: {len(starts)} moves for {len(seq)} bases.")
    starts.append(read.get_tag("ns"))

    quals = read.query_qualities
    out = []
    for a, b in parts:
        piece = copy.copy(read)
        piece.query_name = f"{read.query_name}:{a}:{b}"
        piece.query_sequence = seq[a:b]
        piece.query_qualities = quals[a:b] if quals is not None else None
        for tag in WHOLE_READ_TAGS:
            piece.set_tag(tag, None)
        piece.set_tag("pi", read.query_name)
        piece.set_tag("sp", starts[a], "i")
        piece.set_tag("ns", starts[b] - starts[a], "i")
        piece.set_tag("ts", 0, "i")
        out.append(piece)
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("-i", "--input", required=True, help="unaligned BAM from dorado basecaller --emit-moves")
    p.add_argument("-o", "--output", required=True)
    p.add_argument("-m", "--motif", required=True)
    p.add_argument("-s", "--split-point", choices=["before", "after"], required=True)
    p.add_argument("--min-fragment-length", type=int, required=True)
    p.add_argument("-t", "--threads", type=int, default=1)
    a = p.parse_args()

    n_in = n_out = 0
    with pysam.AlignmentFile(a.input, check_sq=False, threads=a.threads) as bam, \
            pysam.AlignmentFile(a.output, "wb", template=bam, threads=a.threads) as out:
        for read in bam:
            n_in += 1
            if read.has_tag("pi"):
                raise SystemExit(f"{read.query_name} was already split by Dorado (pi tag): drop such reads first.")
            for piece in split(read, a.motif, a.split_point, a.min_fragment_length):
                out.write(piece)
                n_out += 1
    print(f"{n_in} reads in, {n_out} reads out")
    if not n_out:
        raise SystemExit("No reads left after splitting.")


if __name__ == "__main__":
    main()
