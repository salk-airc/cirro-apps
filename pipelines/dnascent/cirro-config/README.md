# Detect BrdU and EdU in Nanopore Reads (DNAscent) main

Source: salk-airc/cirro-apps at `main`

## Inputs

- **pod5** — Folder of the run's raw signal files (.pod5, or .fast5), searched including subfolders.
- **bam** — The reads aligned to the reference (the Dorado aligner or minimap2), as BAM.
- **reference** — The reference genome (FASTA, not gzipped) the reads were aligned to.

## Requirements on your input data

- **bam** — Reads in the BAM must come from the picked POD5 folder (detect matches them by read ID) and be aligned to the picked reference.
- **reference** — Plain FASTA; DNAscent reads it whole and refuses characters other than bases.
- **compute** — With gpu on, detect uses Cirro's GPU queue; the project's "Maximum vCPUs for GPU-enabled instances" must be at least 16.
