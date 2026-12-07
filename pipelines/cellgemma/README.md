# Predict Perturbation Response (CellGemma)

[CellGemma](https://huggingface.co/google/cellgemma-e4b) (Google DeepMind, Apache 2.0) as a Cirro
pipeline: give it unperturbed human cells and a list of drugs, CRISPR knockdowns or cytokines, and it
predicts each population's change in gene expression. The output dataset opens as a viewer (dataset →
**Visualize → Web Viewer**): every prediction in a table, the most increased and decreased genes as
bars and tables, the model's ranked gene list and raw text, and a heatmap comparing predictions.

Predictions are hypotheses to rank for the bench, not measurements, and the model is for research
only (see the [model card](https://huggingface.co/google/cellgemma-e4b)).

## How the model works

CellGemma is a Gemma 4 E4B language model (8B parameters, 4.5B effective) with one token per human
protein-coding gene. Its prompt is a fixed template: the perturbation, the control's top 1,000 genes
in rank order, and the same for a dataset-wide "mean shift" baseline. It answers with a ranked list
of genes that move beyond that baseline (`+GENE` up, `-GENE` down). A small decoder trained on one of
13 datasets then turns the list into predicted expression and log fold change (LFC) for every gene.

## Steps

| Step | Runs on | Does |
|---|---|---|
| `PREP` | CPU, internet | Controls: the `.h5ad` summed per `groupby` value (pseudobulk), decoder's genes, normalized, log1p; or the model's 100 sample cells. Builds one prompt per control × perturbation. Downloads the decoder and gene descriptions from Hugging Face. |
| `PREDICT` | 1 GPU (≥ 24 GB), internet | Downloads the weights (15.5 GB, pinned revision), generates `samples` ranked gene lists per prompt (temperature 0.7, up to 8192 tokens), decodes them to expression and LFC |
| `REPORT` | CPU | `predictions.h5ad`, CSV tables, raw prompts and text, the viewer |

torch 2.15.0 and transformers 5.27.0 are pip-installed into `python:3.12-bookworm` at run time
(Nextflow on AWS Batch needs `ps` in the container). Before wide use: bake an image and keep the
weights as a Cirro reference (`--weights`).

**GPU:** bf16 takes about 18 GB of GPU memory, so an A10G or L4 (24 GB) or larger; `--precision 4bit`
fits a 16 GB T4 but Google has not benchmarked it. A prompt is about 4,100 tokens; a full answer is
up to 8,192 tokens per sample, a few minutes per prediction on an A10G-class GPU (an estimate: not
yet run on Cirro). Cirro's GPU queue needs GPU quota in the project.

## Inputs

**Perturbations CSV** (required), one row each:

| Column | Used for | Example |
|---|---|---|
| `name` | everything: drug name, or gene symbol(s) joined with `+` | `Panobinostat`, `MYC`, `MYC+MAX`, `IFNG` |
| `type` | `drug`, `knockdown`, `cytokine`, `treatment` (clinical, plain name) or `text` | `drug` |
| `smiles` | drugs | `Cc1[nH]c2ccccc2c1CCNCc1ccc(/C=C/C(=O)NO)cc1` |
| `concentration` | drugs, with units (a bare number is read as uM) | `0.5 uM` |
| `text` | `type=text`: the perturbation block written out, used as is | |

Knockdowns and cytokines are described to the model with the gene's knowledge-graph sentence from
the model's `kg_sentences.json` (19,881 genes), as the card says; PREP stops if a symbol has none.

**Controls `.h5ad`** (optional): unperturbed human cells, **raw counts**, HGNC symbols in `var_names`
(or `--gene_column`, e.g. `feature_name` for CELLxGENE files; `--layer` for a counts layer).
`--groupby` makes one control per value of an `obs` column (cell line, donor, cell type). Without an
`.h5ad`, the `tahoe` (A549) and `k562` (K562) decoders use the model's sample cells.

**Decoder:** the training dataset closest to your assay and cells: drugs `tahoe`, `sciplex`,
`emeraldbay`, `l1000` (bulk); CRISPRi `k562`, `hepg2`, `jurkat`, `rpe1`, `vcc`; CRISPRa `norman`;
cytokines on PBMCs `parse`, `dong`; clinical tumor cohorts `tisch`. Decoders do not transfer across
assays with different normalization.

## Outputs

| Path | What |
|---|---|
| `index.html` | the viewer |
| `predictions.h5ad` | one row per prediction (`obs`: control, perturbation); `X` predicted log1p expression; layers `lfc`, `lfc_sd`; `uns['controls']` |
| `tables/predicted_lfc.csv`, `tables/predicted_expression.csv` | every gene × prediction |
| `tables/top_genes.csv` | the most increased and decreased genes per prediction |
| `raw/prompts.jsonl`, `raw/predictions.jsonl` | exact prompts and the model's raw text, every sample |

## Run outside Cirro

```bash
# Needs an NVIDIA GPU for PREDICT
nextflow run pipelines/cellgemma/main.nf -profile docker \
  --perturbations pipelines/cellgemma/test/drugs-tahoe.csv --decoder tahoe --outdir out
```

Without containers (`-profile local`), every step uses the `python3` on `PATH`, which needs
`torch transformers accelerate anndata huggingface_hub`; PREDICT then uses CUDA, Apple MPS or CPU.
On an Apple-silicon Mac with 36 GB this runs at about 6 tokens/s, so test with a low
`--max_new_tokens` and a downloaded model folder in `--weights`:

```bash
test/fetch_test_data.sh   # PBMC 3k (10x, public) with a rough group column
nextflow run pipelines/cellgemma/main.nf -profile local --weights /path/to/cellgemma-e4b \
  --perturbations pipelines/cellgemma/test/cytokines-pbmc.csv \
  --controls pipelines/cellgemma/test/data/pbmc3k-controls.h5ad --groupby group \
  --decoder dong --max_new_tokens 300 --outdir out
```

Open `out/index.html` through any static web server.

## Open questions

- The card gives no example prompt for cytokines; they are written as the gene's knowledge-graph
  sentence with no label (the card's wording). Check against the
  [Hugging Face Space](https://huggingface.co/google/cellgemma-e4b) before relying on cytokine results.
- The card says controls were library-size normalized but not to what total (`--target_sum`,
  default 10,000). Gene ranks in the prompt do not depend on it; decoder magnitudes do.
- `norman` is CRISPR activation, but the card documents only the `Gene knockdown:` label.

## Viewer

Source in `viewer/` (Vite + React + salk-ui). The built `viewer/dist` is committed because the
pipeline copies it into every output; after changing the source run
`NODE_AUTH_TOKEN=$(gh auth token) npm ci && npm run build` in `viewer/` and commit `dist/`.
