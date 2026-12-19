#!/usr/bin/env nextflow
/*
 * dnascent-porec: the Dixon Lab's Pore-C and DNAscent steps (Tessa's poreC_processing.sh) for one
 * sample, as a pipeline for Manticore. Steps run in the script's order; only INDEX (CPU) runs
 * beside BASECALL (GPU), since neither needs the other. One sample per run, so the two GPU steps
 * never share the job's GPU: run several samples as several jobs.
 *
 * INDEX       → DNAscent index on the sample's POD5 folder
 * BASECALL    → dorado basecaller, with move tables for DNAscent
 * DROP_PI     → drop reads Dorado already split (pi tag); this analysis can't use them
 * SPLIT       → split reads at the restriction motif (the lab's own bam_splitting script)
 * ALIGN       → dorado aligner to the reference
 * FILTER_SORT → set the read group's sample, keep MAPQ ≥ 30 primary reads on params.regions, sort
 * DETECT      → DNAscent detect on the GPU
 */
nextflow.enable.dsl = 2

params.sample        = null      // sample name, e.g. SAMPLE1; names the outputs
params.pod5          = null      // the sample's folder of .pod5 files
params.reference     = null      // FASTA to align to (hs38d5_decoy_RPE1.consensus.fa)
params.regions       = null      // BED of regions to keep (hg38_chr.bed: drops the decoy chromosomes)
params.split_script  = null      // bam_splitting_v3.py
params.split_python  = null      // Python with the script's packages, e.g. the poreC_helper conda env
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
params.dnascent_image = 'ghcr.io/salk-airc/dnascent:4.2.1-rust.11'

process INDEX {
    tag "${params.sample}"
    container params.dnascent_image
    cpus 1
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
    cpus 4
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

// No container: runs the lab's script with the lab's own Python, as the bash script did.
process SPLIT {
    tag "${params.sample}"
    cpus 1
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam
    path script

    output:
    path "${params.sample}.split.bam", emit: bam
    path "${params.sample}.split_coords.parquet"

    script:
    """
    ${params.split_python} ${script} -i ${bam} -o ${params.sample}.split.bam \\
        -s ${params.split_point} -m ${params.split_motif} --min-fragment-length ${params.min_fragment} \\
        --sidecar-parquet ${params.sample}.split_coords.parquet
    """
}

process ALIGN {
    tag "${params.sample}"
    container params.dorado_image
    cpus 10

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
    publishDir "${params.outdir}/dorado_split", mode: 'copy'

    input:
    path bam
    path regions

    output:
    path "${params.sample}.split.align.bam"

    script:
    // SM:sample_name is the bash script's literal read-group sample
    """
    samtools reheader -c 'sed "/^@RG/ s/\\tSM:[^\\t]*//; /^@RG/s/\$/\\tSM:sample_name/"' ${bam} \\
    | samtools view -L ${regions} -u -q ${params.min_mapq} -F 0x904 - \\
    | samtools sort -@ ${task.cpus} -o ${params.sample}.split.align.bam -
    """
}

process DETECT {
    tag "${params.sample}"
    container params.dnascent_image
    cpus 10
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
    ['sample', 'pod5', 'reference', 'regions', 'split_script', 'split_python', 'outdir'].each {
        if (!params[it]) error "Set --${it}."
    }
    if (!(params.sample ==~ /[A-Za-z0-9_.-]+/)) error "--sample may hold only letters, digits, _ . and -."
    def pod5 = file(params.pod5, type: 'dir')
    if (!pod5.exists()) error "POD5 folder not found: ${pod5}"
    def reference = file(params.reference, checkIfExists: true)

    def index = INDEX(pod5)
    def split = SPLIT(DROP_PI(BASECALL(pod5)), file(params.split_script, checkIfExists: true)).bam
    def aligned = FILTER_SORT(ALIGN(split, reference), file(params.regions, checkIfExists: true))
    DETECT(aligned, reference, index, pod5)
}
