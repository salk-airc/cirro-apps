#!/usr/bin/env nextflow
/*
 * cellgemma: predict how human cells' gene expression responds to drugs, CRISPR knockdowns and
 * cytokines with Google DeepMind's CellGemma (google/cellgemma-e4b, Apache 2.0), with a results
 * viewer that opens in Cirro (dataset → Visualize → Web Viewer).
 *
 * PREP    → control expression (a lab's .h5ad pseudobulked per group, or the model's sample cells)
 *           × perturbations (CSV) → prompts in the model card's fixed template. CPU, internet (HF).
 * PREDICT → CellGemma generates ranked +GENE/-GENE residual lists on one GPU (≥ 24 GB for bf16);
 *           the dataset's ExpressionDecoder turns them into predicted expression and LFC.
 * REPORT  → predictions.h5ad, CSV tables, raw prompts/outputs and the static viewer.
 *
 * Containers are python:3.12-bookworm (Nextflow on AWS Batch needs `ps`) with packages
 * pip-installed at run time when missing; weights download from Hugging Face at a pinned revision.
 */
nextflow.enable.dsl = 2

params.perturbations  = null          // CSV: name, type, smiles, concentration, text
params.controls       = ''            // .h5ad of unperturbed cells, raw counts; empty = model sample cells
params.groupby        = ''            // obs column: one control per value (e.g. cell_line); empty = all cells
params.gene_column    = ''            // var column with HGNC symbols; empty = var_names
params.layer          = ''            // layer with raw counts; empty = X
params.decoder        = 'tahoe'       // dataset decoder: tahoe, l1000, emeraldbay, sciplex, k562, hepg2,
                                      // jurkat, rpe1, vcc, norman, parse, dong, tisch
params.samples        = 1             // generations per prediction (sampled, temperature 0.7), averaged
params.temperature    = 0.7
params.max_new_tokens = 8192
params.precision      = 'bf16'        // bf16 (≈18 GB GPU memory) or 4bit (16 GB GPUs; not benchmarked)
params.target_sum     = 10000         // library-size normalization before log1p
params.max_jobs       = 500           // controls × perturbations limit
params.title          = 'CellGemma predictions'
params.outdir         = null          // set by Cirro
params.model          = 'google/cellgemma-e4b'
params.revision       = '6212145e0131d3744171739ea5232afc6aaa7c76'   // HF commit, 2026-12
params.weights        = ''            // local copy of the model folder (skips the download)
params.torch_version        = '2.15.0'
params.transformers_version = '5.27.0'

def q(v) { "'" + v.toString().replace("'", "'\\''") + "'" }

// pip install only what the image lacks, so the same script runs in a prepared environment.
def need(String module, String spec) {
    "python3 -c 'import ${module}' 2>/dev/null || pip install --quiet --no-cache-dir --root-user-action=ignore " +
    "--disable-pip-version-check ${q(spec)}"
}

process PREP {
    container 'python:3.12-bookworm'
    cpus 2
    memory { 16.GB * task.attempt }
    errorStrategy { task.exitStatus in [137, 143] && task.attempt < 3 ? 'retry' : 'terminate' }
    maxRetries 2

    input:
    path perturbations, stageAs: 'perturbations.csv'
    path controls, stageAs: 'controls/*'
    path script

    output:
    path 'jobs.jsonl', emit: jobs
    path 'controls.npz', emit: controls
    path 'decoder', type: 'dir', emit: decoder
    path 'prep.json', emit: info

    script:
    def ctl = params.controls ? '--controls controls/*' : ''   // the one staged .h5ad
    """
    ${need('anndata', 'anndata>=0.11')}
    ${need('huggingface_hub', 'huggingface_hub>=1.0')}
    python3 ${script} --perturbations perturbations.csv --decoder ${q(params.decoder)} ${ctl} \\
        --groupby ${q(params.groupby)} --gene-column ${q(params.gene_column)} --layer ${q(params.layer)} \\
        --target-sum ${params.target_sum} --max-jobs ${params.max_jobs} \\
        --model ${q(params.model)} --revision ${q(params.revision)}
    """
}

process PREDICT {
    label 'process_gpu'
    container 'python:3.12-bookworm'
    accelerator 1
    cpus 8
    memory '32 GB'
    time '48h'

    input:
    path jobs
    path controls
    path decoder
    path script
    path weights, stageAs: 'weights/*'

    output:
    path 'predictions.jsonl', emit: predictions
    path '*.npy', emit: arrays
    path 'run.json', emit: run

    script:
    def model = params.weights ? 'weights/*' : 'model'   // the one staged model folder
    """
    ${need('torch', "torch==${params.torch_version}")}
    ${need('transformers', "transformers==${params.transformers_version}")}
    ${need('accelerate', 'accelerate')}
    ${params.precision == '4bit' ? need('bitsandbytes', 'bitsandbytes') : ''}
    nvidia-smi || true
    model=\$(ls -d ${model} 2>/dev/null | head -1 || true)
    if [ -z "\$model" ]; then
      model=model
      python3 - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download(${q(params.model)}, revision=${q(params.revision)}, local_dir='model',
                  allow_patterns=['*.json', 'model-*.safetensors', 'tokenizer*'], ignore_patterns=['decoders/*'])
PY
    fi
    python3 ${script} ${jobs} ${controls} ${decoder} --model "\$model" \\
        --samples ${params.samples} --temperature ${params.temperature} \\
        --max-new-tokens ${params.max_new_tokens} --precision ${params.precision}
    """
}

process REPORT {
    container 'python:3.12-bookworm'
    cpus 2
    memory '8 GB'
    publishDir params.outdir, mode: 'copy'

    input:
    path jobs
    path controls
    path prep
    path predictions
    path arrays
    path run
    path script
    path viewer, stageAs: 'viewer'

    output:
    path 'index.html'
    path 'assets/**'
    path 'index.json'
    path 'compare.json'
    path 'view/*.json'
    path 'predictions.h5ad'
    path 'tables/*.csv'
    path 'raw/*'

    script:
    """
    ${need('anndata', 'anndata>=0.11')}
    python3 ${script} --title ${q(params.title)}
    cp -RL viewer/. .
    """
}

workflow {
    if (!params.perturbations) error "Set --perturbations to a CSV of perturbations (see the README)."
    def decoders = ['tahoe', 'l1000', 'emeraldbay', 'sciplex', 'k562', 'hepg2', 'jurkat', 'rpe1',
                    'vcc', 'norman', 'parse', 'dong', 'tisch']
    if (!(params.decoder in decoders)) error "decoder must be one of ${decoders.join(', ')}."
    if (!params.controls && !(params.decoder in ['tahoe', 'k562']))
        error "The ${params.decoder} decoder has no sample cells: pick a controls .h5ad, or use tahoe or k562."
    if (!(params.precision in ['bf16', '4bit'])) error "precision must be bf16 or 4bit."
    if ((params.samples as int) < 1 || (params.samples as int) > 10) error "samples must be 1 to 10."

    def pert = file(params.perturbations.toString().tokenize(',')[0].trim())
    if (!(pert.name ==~ /(?i).*\.csv$/)) error "perturbations must be a .csv file, not ${pert.name}."
    def ctl = []
    if (params.controls) {
        def picked = params.controls.toString().tokenize(',')*.trim()
        if (picked.size() > 1) error "Pick one controls .h5ad (got ${picked.size()})."
        ctl = [file(picked[0])]
        if (!(ctl[0].name ==~ /(?i).*\.h5ad$/)) error "controls must be an .h5ad file, not ${ctl[0].name}."
    }
    def weights = params.weights ? [file(params.weights)] : []

    PREP(pert, ctl, file("${projectDir}/scripts/prep.py"))
    PREDICT(PREP.out.jobs, PREP.out.controls, PREP.out.decoder, file("${projectDir}/scripts/predict.py"), weights)
    REPORT(PREP.out.jobs, PREP.out.controls, PREP.out.info, PREDICT.out.predictions, PREDICT.out.arrays,
           PREDICT.out.run, file("${projectDir}/scripts/report.py"), file("${projectDir}/viewer/dist"))
}
