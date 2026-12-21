#!/usr/bin/env nextflow
/*
 * dnascent-porec: the Dixon Lab's Pore-C and DNAscent steps (poreC_processing.sh) for one
 * sample, as a pipeline for Cirro and Manticore. Steps run in the script's order; only INDEX (CPU)
 * runs beside BASECALL (GPU), since neither needs the other. One sample per run, so on Manticore the
 * two GPU steps never share the job's GPU: run several samples as several jobs.
 *
 * INDEX       → DNAscent index on the sample's POD5 folder
 * BASECALL    → dorado basecaller, with move tables for DNAscent
 * DROP_PI     → drop reads Dorado already split (pi tag); this analysis can't use them
 * SPLIT       → split reads at the restriction motif, with each piece's place in the raw signal
 * ALIGN       → dorado aligner to the reference
 * FILTER_SORT → set the read group's sample, keep MAPQ ≥ 30 primary reads (on params.regions, if set), sort
 * DETECT      → DNAscent detect on the GPU
 */
nextflow.enable.dsl = 2

params.sample        = null      // sample name, e.g. SAMPLE1; names the outputs
params.pod5          = null      // the sample's folder of .pod5 files
params.reference     = null      // FASTA to align to (hs38d5_decoy_RPE1.consensus.fa)
params.regions       = null      // optional BED of regions to keep (hg38_chr.bed: drops the decoy chromosomes)
params.split_script  = null      // optional: the lab's bam_splitting_v3.py instead of scripts/split_reads.py
params.split_python  = null      // Python with that script's packages, e.g. the poreC_helper conda env
params.outdir        = null
params.dorado_model  = 'hac'
params.split_motif   = 'CATG'
params.split_point   = 'after'
params.min_fragment  = 20
params.min_mapq      = 30
params.min_quality   = 30        // DNAscent detect -q
params.min_length    = 100       // DNAscent detect -l
params.dorado_image  = 'ontresearch/dorado:sha9809639e07a927bcc0f584dadd5e59674cf59f3f'
params.samtools_image = 'quay.io/biocontainers/samtools:1.25--h9dcdb79_0'
params.pysam_image   = 'quay.io/biocontainers/pysam:0.24.1--py313h4b224ce_0'
params.dnascent_image = 'ghcr.io/salk-airc/dnascent:4.2.1-rust.11'

process INDEX {
    tag "${params.sample}"
    container params.dnascent_image
    cpus 1
    memory '4 GB'
    time '24h'
    publishDir "${params.outdir}/index", mode: 'copy'

    input:
    path pod5, stageAs: 'pod5'

    output:
    path "${params.sample}_index.dnascent"

    script:
    // DNAscent stores the paths as given (pod5/...), so DETECT stages the folder under the same name
    """
    DNAscent index -f pod5 -o ${params.sample}_index.dnascent
    """
}

process BASECALL {
    tag "${params.sample}"
    container params.dorado_image
    label 'process_gpu'
    cpus 8
    memory '28 GB'
    time '48h'
    publishDir "${params.outdir}/basecalling", mode: 'copy'

    input:
    path pod5, stageAs: 'pod5'

    output:
    path "${params.sample}.bam"

    script:
    """
    dorado basecaller ${params.dorado_model} --emit-moves --device cuda:all pod5/ > ${params.sample}.bam
    """
}

process DROP_PI {
    tag "${params.sample}"
    container params.samtools_image
    cpus 8
    memory '8 GB'
    time '12h'
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam

    output:
    path "${params.sample}.no_adaptorSplit.bam"

    script:
    """
    samtools view -e '![pi]' -@ ${task.cpus} -b -o ${params.sample}.no_adaptorSplit.bam ${bam}
    """
}

// The lab's own script runs with the lab's own Python and no container, as the bash script did.
process SPLIT {
    tag "${params.sample}"
    container(params.split_script ? null : params.pysam_image)
    cpus 4
    memory '8 GB'
    time '24h'
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam
    path script

    output:
    path "${params.sample}.split.bam", emit: bam
    path "${params.sample}.split_coords.parquet", optional: true

    script:
    def run = params.split_script
        ? "${params.split_python} ${script} --sidecar-parquet ${params.sample}.split_coords.parquet"
        : "python3 ${script} -t ${task.cpus}"
    """
    ${run} -i ${bam} -o ${params.sample}.split.bam \\
        -s ${params.split_point} -m ${params.split_motif} --min-fragment-length ${params.min_fragment}
    """
}

process ALIGN {
    tag "${params.sample}"
    container params.dorado_image
    cpus 10
    memory '48 GB'
    time '24h'

    input:
    path bam
    path reference

    output:
    path "${params.sample}.split.align.unsorted.bam"

    script:
    """
    dorado aligner ${reference} -t ${task.cpus} --mm2-opts "-Y -x map-ont" ${bam} > ${params.sample}.split.align.unsorted.bam
    """
}

process FILTER_SORT {
    tag "${params.sample}"
    container params.samtools_image
    cpus 4
    memory '16 GB'
    time '12h'
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam
    path regions

    output:
    path "${params.sample}.split.align.bam"

    script:
    // SM:sample_name is the bash script's literal read-group sample
    def keep = regions ? "-L ${regions}" : ''
    """
    samtools reheader -c 'sed "/^@RG/ s/\\tSM:[^\\t]*//; /^@RG/s/\$/\\tSM:sample_name/"' ${bam} \\
    | samtools view ${keep} -u -q ${params.min_mapq} -F 0x904 - \\
    | samtools sort -@ ${task.cpus} -o ${params.sample}.split.align.bam -
    """
}

process DETECT {
    tag "${params.sample}"
    container params.dnascent_image
    label 'process_gpu'
    cpus 16
    memory '56 GB'
    time '48h'
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam
    path reference
    path index
    path pod5, stageAs: 'pod5'

    output:
    path "${params.sample}.split.align.mod.bam"

    script:
    """
    DNAscent detect -l ${params.min_length} -q ${params.min_quality} -t ${task.cpus} --GPU 0 \\
        -b ${bam} -r ${reference} -i ${index} -o ${params.sample}.split.align.mod.bam
    test -s ${params.sample}.split.align.mod.bam
    """
}

workflow {
    ['sample', 'pod5', 'reference', 'outdir'].each {
        if (!params[it]) error "Set --${it}."
    }
    if (params.split_script && !params.split_python) error "--split_script needs --split_python."
    if (!(params.split_point in ['before', 'after'])) error "--split_point must be before or after."
    if (!(params.split_motif ==~ /[ACGT]+/)) error "--split_motif may hold only A, C, G and T."
    if (!(params.sample ==~ /[A-Za-z0-9_.-]+/)) error "--sample may hold only letters, digits, _ . and -."
    def pod5 = file(params.pod5, type: 'dir')
    if (!pod5.exists()) error "POD5 folder not found: ${pod5}"
    def reference = file(params.reference, checkIfExists: true)

    def script = file(params.split_script ?: "${projectDir}/scripts/split_reads.py", checkIfExists: true)
    def regions = params.regions ? file(params.regions, checkIfExists: true) : []

    def index = INDEX(pod5)
    def split = SPLIT(DROP_PI(BASECALL(pod5)), script).bam
    def aligned = FILTER_SORT(ALIGN(split, reference), regions)
    DETECT(aligned, reference, index, pod5)
}
