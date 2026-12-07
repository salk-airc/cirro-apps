---
workflow:
  name: Predict Perturbation Response (CellGemma)
  repository: salk-airc/cirro-apps
  entrypoint: pipelines/cellgemma/main.nf
  version: cellgemma
  executor: NEXTFLOW
  executor_version: null
inputs:
  - name: perturbations
    description: CSV of perturbations, one per row (name, type, smiles, concentration, text).
    type: file
    required: true
    multiple: false
    pattern: '\.(csv|CSV)$'
  - name: controls
    description: Optional .h5ad of unperturbed human cells with raw counts. Empty = the model's own sample cells (tahoe A549 or k562 K562 decoders only).
    type: file
    required: false
    multiple: false
    pattern: '\.h5ad$'
parameters:
  - name: decoder
    type: string
    group: prediction
    required: true
    default: tahoe
    choices: [tahoe, l1000, emeraldbay, sciplex, k562, hepg2, jurkat, rpe1, vcc, norman, parse, dong, tisch]
    description: Dataset decoder matching the assay and cell context (drugs in cancer lines tahoe; CRISPRi k562/hepg2/jurkat/rpe1; CRISPRa norman; cytokines on PBMCs parse/dong; tumors tisch)
  - name: groupby
    type: string
    group: prediction
    required: false
    default: ''
    description: obs column of the .h5ad; one control (pseudobulk) per value, such as cell_line. Empty = all cells as one control.
  - name: samples
    type: integer
    group: prediction
    required: true
    default: 1
    description: Generations per prediction (sampled at temperature 0.7), averaged; more samples give an SD per gene. 1 to 10.
  - name: title
    type: string
    group: prediction
    required: true
    default: CellGemma predictions
    description: Title shown at the top of the results viewer
  - name: gene_column
    type: string
    group: advanced
    required: false
    default: ''
    description: var column with HGNC gene symbols (e.g. feature_name for CELLxGENE files). Empty = var_names.
  - name: layer
    type: string
    group: advanced
    required: false
    default: ''
    description: Layer with raw counts. Empty = X.
  - name: target_sum
    type: number
    group: advanced
    required: true
    default: 10000
    description: Library-size normalization total before log1p (the card does not state its value)
  - name: max_new_tokens
    type: integer
    group: advanced
    required: true
    default: 8192
    description: Generation limit per sample. The card's benchmarks use 8192; lower is faster but cuts the ranked list short.
  - name: precision
    type: string
    group: advanced
    required: true
    default: bf16
    choices: [bf16, 4bit]
    description: bf16 needs about 18 GB of GPU memory (A10G, L4 or larger). 4bit fits a 16 GB T4 but is not benchmarked.
  - name: max_jobs
    type: integer
    group: advanced
    required: true
    default: 500
    description: Largest number of predictions (controls × perturbations) a run may make
  - name: revision
    type: string
    group: advanced
    required: true
    default: 6212145e0131d3744171739ea5232afc6aaa7c76
    description: Hugging Face commit of google/cellgemma-e4b
outputs:
  - path: index.html
    description: Results viewer. Open with Visualize → Web Viewer.
    required: true
  - path: predictions.h5ad
    description: AnnData, one row per prediction (control × perturbation); X predicted log1p expression, layers lfc and lfc_sd
    required: true
  - path: tables/
    description: predicted_lfc.csv and predicted_expression.csv (every gene × prediction), top_genes.csv
    required: true
  - path: raw/
    description: The exact prompts and the model's raw text for every sample
    required: true
  - path: index.json
    description: Run settings and one entry per prediction (viewer data; view/ and compare.json too)
    required: true
constraints:
  - applies_to: controls
    description: Human cells, raw (integer) counts, HGNC gene symbols in var_names or gene_column. PREP fails if fewer than 30% of the decoder's genes are found and warns if values are not whole counts.
    verify: |-
      python3 -c "import anndata,sys;a=anndata.read_h5ad(sys.argv[1],backed='r');print(a);print(a.var_names[:10].tolist())" controls.h5ad
  - applies_to: perturbations
    description: Knockdown and cytokine names must be gene symbols present in the model's kg_sentences.json (19,881 genes); drugs need a SMILES and a concentration with units to match training.
    verify: |-
      head -5 perturbations.csv
  - applies_to: network
    description: PREP and PREDICT download from huggingface.co (decoder files, about 100 MB; weights 15.5 GB in PREDICT) unless weights points at a stored copy.
    verify: |-
      curl -s -o /dev/null -w '%{http_code}' https://huggingface.co/api/models/google/cellgemma-e4b
  - applies_to: compute
    description: PREDICT needs one GPU with at least 24 GB (bf16) or 16 GB (4bit), through the process_gpu label → Cirro GPU queue. The project must allow GPU instances (salk_airc_lab had a GPU vCPU quota of 0).
    verify: |-
      echo "check the project's GPU limit in Cirro project settings"
cirro:
  process_id: null
  category: Single-cell
  input_mode: browse
  managed_parameters:
    - name: outdir
      role: output_directory
      note: Set by Cirro at launch
    - name: weights
      role: reference
      note: Optional local copy of the model folder; empty = download from Hugging Face each run
---

# Predict Perturbation Response (CellGemma)

Google DeepMind's CellGemma (`google/cellgemma-e4b`, Apache 2.0, ungated on Hugging Face): a Gemma 4
E4B model (8B parameters, 4.5B effective) fine-tuned to predict how a human cell population's gene
expression responds to a small molecule, a CRISPR knockdown/activation, a cytokine or a clinical
treatment. Two stages: CellGemma writes a ranked list of genes up (`+GENE`) and down (`-GENE`) beyond
a dataset-wide mean shift; a small per-dataset MLP decoder turns that list into continuous
predicted expression and log fold change.

Workflow: `pipelines/cellgemma/` in github.com/salk-airc/cirro-apps.
PREP (CPU: pseudobulk controls, build prompts in the card's exact template) → PREDICT (one GPU:
CellGemma + decoder) → REPORT (AnnData, CSV, raw text, static viewer).
Container `python:3.12-bookworm` with torch 2.15.0 / transformers 5.27.0 pip-installed at run time.

Judgment calls:
- Controls are pseudobulks (sum of raw counts per `groupby` value, decoder's genes, normalized to
  `target_sum`, log1p), as the card says training data was prepared. The card does not give the
  normalization total; it changes only decoder magnitudes, not the gene ranks in the prompt.
- Without an .h5ad, the 100 sample cells the model ships (tahoe: A549; k562: K562) are pseudobulked
  into one control, so a lab can try the model with only a perturbation list.
- Gene universe = the decoder's `mean_delta_global.json` genes; prompt lists use the top 1,000.
- Cytokines are written as the gene's knowledge-graph sentence with no label, following the card's
  wording ("its gene name followed by that gene's knowledge-graph sentence"; the sentence starts
  with the name). The card gives no example: check against the Hugging Face Space before relying on
  cytokine results. Combinations are `+`-joined symbols (`MYC+MAX`), one block per gene.
- Drug combinations and anything unusual go in `type=text` with the block written out.
- LFC = predicted − control (log1p), so it includes the dataset mean shift, as in the card.
- Sampling follows the card (do_sample, temperature 0.7, 8192 tokens); `samples` averages several.
- cirro-config/process-form.json was written by hand from this spec; regenerate with care.
- Weights (15.5 GB) download each run. Store them as a Cirro reference (`weights`) or bake an image
  before wide use.
