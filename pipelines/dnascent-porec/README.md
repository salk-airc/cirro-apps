# Pore-C with BrdU and EdU Detection (DNAscent)

The Dixon Lab's Pore-C processing (`poreC_processing.sh`) as a Nextflow pipeline for Cirro and Manticore:
basecall one sample with Dorado, split the reads at the restriction motif, align them, and find
BrdU and EdU with [DNAscent](https://github.com/salk-airc/DNAscent) on a GPU.

## Steps

The steps run in the bash script's order. `INDEX` runs beside `BASECALL`, since neither needs the other.

| Step | Image | Does |
|---|---|---|
| `INDEX` | dnascent | `DNAscent index` on the POD5 folder |
| `BASECALL` | dorado | `dorado basecaller hac --emit-moves` on the job's GPU |
| `DROP_PI` | samtools | drops reads Dorado already split (`pi` tag) |
| `SPLIT` | pysam | [`split_reads.py`](scripts/split_reads.py) cuts each read after every `CATG` and drops pieces under 20 bases |
| `ALIGN` | dorado | `dorado aligner` with `-Y -x map-ont` |
| `FILTER_SORT` | samtools | sets the read group's sample, keeps MAPQ ≥ 30 primary reads (in the BED regions, if given), sorts |
| `DETECT` | dnascent | `DNAscent detect -l 100 -q 30 --GPU 0` |

Each piece is named `<read>:<start>:<end>` and carries the tags DNAscent uses to find its part of the
raw signal: `pi` (the original read), `sp` (first sample) and `ns` (number of samples). They come from
Dorado's move table. `python3 test/test_split_reads.py` checks this step (needs pysam).

## Run on Cirro

One sample per run. Pick the sample's POD5 folder and the reference genome, and optionally a BED file
of regions to keep. Basecalling and detection each need a GPU, so the project's GPU limit must be at
least 16 vCPUs. [`design-spec.md`](design-spec.md) lists every setting and output.

## Run on Manticore

One sample per job. Each job gets its own GPU, so the two GPU steps never share one.

```bash
#!/bin/bash
#SBATCH -p gpu --gres=gpu:1 -c 16 --mem=64G -t 24:00:00
#SBATCH --array=0-1
samples=(SAMPLE1 SAMPLE2)
s=${samples[$SLURM_ARRAY_TASK_ID]}
run=/path/to/run

nextflow -c /opt/manticore/nextflow/manticore.config run pipelines/dnascent-porec/main.nf \
  -work-dir $run/work/$s \
  --sample $s --pod5 $run/pod5/$s --outdir $run \
  --reference hs38d5_decoy_RPE1.consensus.fa --regions hg38_chr.bed
```

Outputs use the bash script's names and folders:

- `basecalling/<sample>.bam`
- `dorado_split/`:
  - `<sample>.no_adaptorSplit.bam`
  - `<sample>.split.bam`
  - `<sample>.split.align.bam`
  - `<sample>.split.align.mod.bam`
- `index/<sample>_index.dnascent`

Add `-resume` to rerun after a failure without repeating the finished steps. Delete
`work/<sample>` once the outputs look right, because it holds a second copy of every BAM.

To split with the lab's own script instead, add `--split_script bam_splitting_v3.py` and
`--split_python /path/to/envs/poreC_helper/bin/python3`. It also writes
`dorado_split/<sample>.split_coords.parquet`.

Settings: `--dorado_model` (default `hac`), `--split_motif` (`CATG`), `--split_point` (`after`),
`--min_fragment` (20), `--min_mapq` (30), `--min_quality` (30), `--min_length` (100), and the
images: `--dorado_image`, `--samtools_image`, `--pysam_image`, `--dnascent_image`.
