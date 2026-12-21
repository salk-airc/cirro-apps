---
workflow:
  name: Pore-C with BrdU and EdU Detection (DNAscent)
  repository: salk-airc/cirro-apps
  entrypoint: pipelines/dnascent-porec/main.nf
  version: main
  executor: NEXTFLOW
  executor_version: null
inputs:
  - name: pod5
    description: Folder of one sample's raw signal files (.pod5).
    type: folder
    required: true
  - name: reference
    description: The genome to align to (FASTA, not gzipped).
    type: file
    group: alignment
    required: true
    pattern: '\.(fa|fasta|fna)$'
  - name: regions
    description: Keep only reads in these regions (BED), for example to drop decoy chromosomes. Empty keeps the whole genome.
    type: file
    group: alignment
    required: false
    pattern: '\.bed$'
parameters:
  - name: sample
    type: string
    required: true
    description: Names the output files. Letters, digits, _ . and - only.
  - name: dorado_model
    type: string
    group: basecalling
    required: true
    default: hac
    choices: [fast, hac, sup]
    description: More accurate models take longer. Dorado picks the newest model that fits the POD5 files.
  - name: split_motif
    type: string
    group: splitting
    required: true
    default: CATG
    description: The restriction enzyme's site, for example CATG for NlaIII or GATC for DpnII.
  - name: split_point
    type: string
    group: splitting
    required: true
    default: after
    choices: [after, before]
    description: Which side of the site to cut on. NlaIII cuts after CATG, DpnII before GATC.
  - name: min_fragment
    type: integer
    group: splitting
    required: true
    default: 20
    description: Drop shorter pieces.
  - name: min_mapq
    type: integer
    group: alignment
    required: true
    default: 30
    description: Drop reads with a lower mapping quality.
  - name: min_quality
    type: integer
    group: detection
    required: true
    default: 30
    description: Skip reads with a lower mapping quality (detect -q).
  - name: min_length
    type: integer
    group: detection
    required: true
    default: 100
    description: Skip reads with fewer aligned bases (detect -l, at least 100). Below 1000, calls get less accurate.
outputs:
  - path: dorado_split/<sample>.split.align.mod.bam
    description: BrdU and EdU calls on the split, aligned reads
    required: true
  - path: dorado_split/<sample>.split.align.bam
    description: Split reads, aligned, filtered and sorted
    required: true
  - path: dorado_split/<sample>.split.bam
    description: Split reads before alignment, named <read>:<start>:<end>
    required: true
  - path: dorado_split/<sample>.no_adaptorSplit.bam
    description: Basecalled reads without the ones Dorado already split
    required: true
  - path: basecalling/<sample>.bam
    description: All basecalled reads, with move tables
    required: true
  - path: index/<sample>_index.dnascent
    description: Read ID to raw signal file index used by detect
    required: true
constraints:
  - applies_to: pod5
    description: One sample per run. Dorado needs a model for the POD5 files' chemistry; DNAscent needs R10.4.1 reads.
    verify: |-
      find "$POD5" -name '*.pod5' | head -3
  - applies_to: reference
    description: Plain FASTA; DNAscent reads it whole and refuses characters other than bases.
    verify: |-
      head -c 1 "$REFERENCE" | grep -q '>'
  - applies_to: compute
    description: Basecalling and detect need a GPU; the project's "Maximum vCPUs for GPU-enabled instances" must be at least 16.
    verify: |-
      echo "check the project's GPU limit in Cirro project settings"
cirro:
  process_id: null
  category: Genomics
  input_mode: browse
  managed_parameters:
    - name: outdir
      role: output_directory
      note: Set by Cirro at launch
---

# Pore-C with BrdU and EdU Detection (DNAscent)

The Dixon Lab's Pore-C processing for one sample: basecall the raw signal with Dorado, split the
reads at the restriction site, align the pieces, and find BrdU and EdU in them with DNAscent
(salk-airc/DNAscent).

Workflow: `pipelines/dnascent-porec/` in github.com/salk-airc/cirro-apps. INDEX and BASECALL →
DROP_PI → SPLIT → ALIGN → FILTER_SORT → DETECT. BASECALL and DETECT use a GPU.

The form in cirro-config is written by hand, like `pipelines/dnascent`, because the generator turns
file inputs into reference-library pickers. Keep it in step with this spec.

Judgment calls:
- One sample per run, as in the lab's script.
- `split_script`, `split_python` and the image settings are for Manticore only and not on the form.
- No CPU option: basecalling on CPUs is too slow to be useful.
- Batch only (the default). HealthOmics can't pull from ghcr.io.

Tested on Manticore 2026-12-21 (Nextflow 25.10.8, Apptainer, one A40) on the DNAscent repo's test
data (2 POD5 files, 27 reads, a 116 MB reference): all seven steps ran, and splitting at CATG gave
1,278 pieces. `DNAscent align` gave the pieces the same signal as the unsplit reads (r = 0.997 over
115,986 positions). These reads are 4 kHz, so that run used an older Dorado image (April 2025); the
pinned one refuses them. Not tested: basecalling with the pinned Dorado image, and the splitter
against the lab's own script.
