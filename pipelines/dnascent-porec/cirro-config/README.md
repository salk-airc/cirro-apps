# Pore-C with BrdU and EdU Detection (DNAscent)

Source: salk-airc/cirro-apps at `main`

Basecalls one Pore-C sample with Dorado, splits the reads at the restriction site, aligns the pieces, and finds BrdU and EdU in them with DNAscent.

## Inputs

- **Sample name**: names the output files.
- **POD5 folder**: one sample's raw signal files (.pod5), from an R10.4.1 flow cell.
- **Reference genome**: plain FASTA, not gzipped.
- **Regions to keep** (optional): BED file. Reads outside these regions are dropped.

## Outputs

- `dorado_split/<sample>.split.align.mod.bam`: BrdU and EdU calls on the split, aligned reads.
- `dorado_split/<sample>.split.align.bam`: the reads given to DNAscent.
- `basecalling/<sample>.bam`: all basecalled reads.

Each piece of a split read is named `<read>:<start>:<end>`, and its `pi` tag holds the original read's name.

Basecalling and detection each need a GPU, so the project's "Maximum vCPUs for GPU-enabled instances" must be at least 16.
