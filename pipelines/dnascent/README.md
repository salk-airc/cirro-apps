# Detect BrdU and EdU in Nanopore Reads (DNAscent)

Finds BrdU and EdU in Oxford Nanopore reads with [DNAscent](https://github.com/salk-airc/DNAscent),
AIRC's Rust rewrite of [DNAscent 4.2.1](https://github.com/MBoemo/DNAscent) that runs `detect` on a
GPU. Optionally runs `forkSense` to find analogue tracks, replication forks, origins and
terminations.

## Steps

| Step | Runs on | Does |
|---|---|---|
| `DETECT` | 1 GPU and 16 CPUs (`gpu`, default on), or 16 CPUs | `DNAscent index` on the POD5 folder, then `DNAscent detect` |
| `FORKSENSE` | 8 CPUs, only with `forksense` on | `DNAscent forkSense` on the calls, plus the bed files picked |

Both use `ghcr.io/salk-airc/dnascent`. The image has no CUDA of its own; on a GPU it uses the
host's NVIDIA driver.

## What you need

- The run's folder of `.pod5` (or `.fast5`) files. Subfolders are included.
- The reads aligned to a reference, as BAM (from the Dorado aligner or minimap2). The reads must
  come from that POD5 folder.
- The reference FASTA they were aligned to, not gzipped.
- With `gpu` on, the project's GPU limit ("Maximum vCPUs for GPU-enabled instances") at 16 or more.

## Outputs

- `<bam name>.detect.bam`: per read and position, the BrdU and EdU probabilities as modified-base
  tags, for IGV or modkit. With `detect_format` set to `detect`, DNAscent's text format
  `<bam name>.detect` instead.
- `index.dnascent`: the read to POD5 file index `detect` used.
- `forkSense/`: `<bam name>.forkSense` and the bed files picked.

## Run outside Cirro

```bash
nextflow run pipelines/dnascent/main.nf -profile docker \
  --pod5 pod5/ --bam aligned.bam --reference genome.fa --forksense true --outdir out
```

On Manticore, use Apptainer with the GPU passed through (`apptainer.enabled = true`,
`apptainer.runOptions = "--nv"`) inside a job with `--gres=gpu:1 -c 16`.
