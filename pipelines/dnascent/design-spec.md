---
workflow:
  name: Detect BrdU and EdU in Nanopore Reads (DNAscent)
  repository: salk-airc/cirro-apps
  entrypoint: pipelines/dnascent/main.nf
  version: main
  executor: NEXTFLOW
  executor_version: null
inputs:
  - name: pod5
    description: Folder of the run's raw signal files (.pod5, or .fast5), searched including subfolders.
    type: folder
    required: true
  - name: bam
    description: The reads aligned to the reference (the Dorado aligner or minimap2), as BAM.
    type: file
    group: alignment
    required: true
    pattern: '\.bam$'
  - name: reference
    description: The reference genome (FASTA, not gzipped) the reads were aligned to.
    type: file
    group: alignment
    required: true
    pattern: '\.(fa|fasta|fna)$'
parameters:
  - name: min_quality
    type: integer
    group: alignment
    required: true
    default: 20
    description: Skip reads with a lower mapping quality (detect -q)
  - name: min_length
    type: integer
    group: alignment
    required: true
    default: 1000
    description: Skip reads with fewer aligned bases (detect -l, at least 100). Below 1000, calls get less accurate.
  - name: detect_format
    type: string
    group: alignment
    required: true
    default: bam
    choices: [bam, detect]
    description: bam writes a modified-base BAM that IGV and modkit read; detect writes DNAscent's text format.
  - name: forksense
    type: boolean
    group: forksense
    required: true
    default: false
    description: Also run forkSense on the calls to find analogue tracks, replication forks, origins and terminations.
  - name: analogue_order
    type: string
    group: forksense
    required: true
    default: BrdU,EdU
    choices: ['BrdU,EdU', 'EdU,BrdU']
    when: forksense == true
    description: The order the analogues were pulsed in.
  - name: mark_analogues
    type: boolean
    group: forksense
    required: true
    default: true
    when: forksense == true
    description: Write BrdU and EdU tracks as bed files
  - name: mark_forks
    type: boolean
    group: forksense
    required: true
    default: true
    when: forksense == true
    description: Write left and right moving forks as bed files
  - name: mark_origins
    type: boolean
    group: forksense
    required: true
    default: true
    when: forksense == true
    description: Write replication origins as a bed file
  - name: mark_terminations
    type: boolean
    group: forksense
    required: true
    default: true
    when: forksense == true
    description: Write replication terminations as a bed file
  - name: make_signatures
    type: boolean
    group: forksense
    required: true
    default: false
    when: forksense == true
    description: Write replication stress signatures at forks as bed files
  - name: gpu
    type: boolean
    group: advanced
    required: true
    default: true
    description: Run detect on a GPU (needs the project's GPU limit above 0). Off runs on 16 CPUs, many times slower.
outputs:
  - path: <bam name>.detect.bam
    description: BrdU and EdU calls per read and position (<bam name>.detect with detect_format detect)
    required: true
  - path: index.dnascent
    description: Read ID to raw signal file index used by detect
    required: true
  - path: forkSense/
    description: With forksense on, <bam name>.forkSense and its bed files
    required: false
constraints:
  - applies_to: bam
    description: Reads in the BAM must come from the picked POD5 folder (detect matches them by read ID) and be aligned to the picked reference.
    verify: |-
      samtools view "$BAM" | head -1000 | cut -f1 | sort -u | head -3
  - applies_to: reference
    description: Plain FASTA; DNAscent reads it whole and refuses characters other than bases.
    verify: |-
      head -c 1 "$REFERENCE" | grep -q '>'
  - applies_to: compute
    description: With gpu on, detect uses Cirro's GPU queue; the project's "Maximum vCPUs for GPU-enabled instances" must be at least 16.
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

# Detect BrdU and EdU in Nanopore Reads (DNAscent)

Runs DNAscent (salk-airc/DNAscent, AIRC's Rust rewrite of MBoemo/DNAscent 4.2.1) on a nanopore run:
`index` on the raw signal folder, `detect` on the aligned reads, and optionally `forkSense` for
replication forks, origins and terminations.

Workflow: `pipelines/dnascent/` in github.com/salk-airc/cirro-apps. DETECT (index + detect, one GPU
or 16 CPUs) → FORKSENSE (optional, CPU).

Tested on Manticore 2026-12-16 (Nextflow 25.10.8, Apptainer, one A40) on the DNAscent repo's test
data (2 POD5 files, rust/testdata/remora/mod_mappings.bam, a 116 MB reference): GPU with modbam and
forkSense, GPU with modbam alone, CPU with `.detect` and forkSense. The form in cirro-config was
generated from this spec, then edited by hand: file pickers for the BAM and reference (the generator
made them reference-library pickers) and plain titles.

Judgment calls:
- The POD5 folder is the primary input (no group); the BAM and reference are picked files.
- index and detect share one task, so a large POD5 folder is staged once and the index's relative
  paths stay valid.
- Alignment is not part of the pipeline: labs bring the BAM from Dorado or minimap2.
- seeBreaks is left out; it needs a second (control) run and is rarely used.
- Batch only (the default). HealthOmics, which Sam suggested, can't pull from ghcr.io; it needs the
  image mirrored to quay.io or public.ecr.aws first.
