#!/usr/bin/env nextflow
/*
 * dnascent: BrdU and EdU detection in Oxford Nanopore reads with DNAscent
 * (github.com/salk-airc/DNAscent, the Rust rewrite of github.com/MBoemo/DNAscent).
 *
 * DETECT    → DNAscent index on the POD5 (or fast5) folder, then DNAscent detect on the aligned
 *             reads, on a GPU when params.gpu (CPU otherwise). One task, so the raw signal is
 *             staged once and the index's file paths stay valid.
 * FORKSENSE → optional: analogue tracks, forks, origins and terminations as bed files.
 */
nextflow.enable.dsl = 2

params.pod5              = null       // folder of .pod5 (or .fast5) files
params.bam               = null       // reads aligned to params.reference (Dorado aligner or minimap2)
params.reference         = null       // FASTA the reads were aligned to
params.outdir            = null       // set by Cirro
params.min_quality       = 20
params.min_length        = 1000
params.detect_format     = 'bam'      // bam (modbam) or detect (text)
params.gpu               = true
params.forksense         = false
params.analogue_order    = 'BrdU,EdU'
params.mark_analogues    = true
params.mark_forks        = true
params.mark_origins      = true
params.mark_terminations = true
params.make_signatures   = false
params.image             = 'ghcr.io/salk-airc/dnascent:4.2.1-rust.10'

def flag(v) { v.toString().toLowerCase() in ['true', '1', 'yes'] }

process DETECT {
    tag "${name}"
    label(params.gpu.toString().toLowerCase() in ['true', '1', 'yes'] ? 'process_gpu' : 'process_cpu')
    container params.image
    cpus 16
    memory '56 GB'
    time '48h'
    publishDir params.outdir, mode: 'copy'

    input:
    val name
    path pod5, stageAs: 'pod5'
    path bam
    path reference

    output:
    path out, emit: detect
    path 'index.dnascent'

    script:
    out = params.detect_format == 'bam' ? "${name}.detect.bam" : "${name}.detect"
    def gpu = flag(params.gpu) ? '--GPU 0' : ''
    """
    if [ -n "${gpu}" ]; then nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || true; fi
    DNAscent index -f pod5 -o index.dnascent
    DNAscent detect -b ${bam} -r ${reference} -i index.dnascent -o ${out} \\
        -t ${task.cpus} -q ${params.min_quality} -l ${params.min_length} ${gpu}
    test -s ${out}
    """
}

process FORKSENSE {
    tag "${detect.name}"
    container params.image
    cpus 8
    memory '16 GB'
    time '24h'
    publishDir "${params.outdir}/forkSense", mode: 'copy'

    input:
    path detect

    output:
    path '*.forkSense'
    path '*.bed', optional: true

    script:
    def marks = [
        mark_analogues: '--markAnalogues', mark_forks: '--markForks', mark_origins: '--markOrigins',
        mark_terminations: '--markTerminations', make_signatures: '--makeSignatures',
    ].findAll { k, v -> flag(params[k]) }.values().join(' ')
    """
    DNAscent forkSense -d ${detect} -o ${detect.name.replaceAll(/(\.detect)?(\.bam)?$/, '')}.forkSense \\
        --order ${params.analogue_order} -t ${task.cpus} ${marks}
    """
}

workflow {
    if (!params.pod5) error "Set --pod5 to the folder of .pod5 (or .fast5) files."
    if (!params.bam) error "Set --bam to the reads aligned to the reference."
    if (!params.reference) error "Set --reference to the FASTA the reads were aligned to."
    if (!(params.detect_format in ['bam', 'detect'])) error "--detect_format must be bam or detect."
    if (!(params.analogue_order in ['BrdU,EdU', 'EdU,BrdU'])) error "--analogue_order must be BrdU,EdU or EdU,BrdU."

    def pod5 = file(params.pod5, type: 'dir')
    if (!pod5.exists()) error "POD5 folder not found: ${pod5}"
    def bam = file(params.bam)
    def name = bam.name.replaceAll(/\.bam$/, '').replaceAll(/[^A-Za-z0-9_.-]+/, '_')

    DETECT(name, pod5, bam, file(params.reference))
    if (flag(params.forksense)) FORKSENSE(DETECT.out.detect)
}
