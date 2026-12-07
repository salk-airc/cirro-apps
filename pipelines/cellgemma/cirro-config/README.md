# Predict Perturbation Response (CellGemma) cellgemma

Source: salk-airc/cirro-apps at `cellgemma`

## Inputs

- **perturbations** — CSV of perturbations, one per row.
- **controls** — Optional .h5ad of unperturbed human cells with raw counts. Empty = the model's sample cells (tahoe or k562 decoders only).

## Requirements on your input data

- **controls** — Human cells, raw counts, HGNC gene symbols. PREP fails if under 30% of the decoder's genes are found.
- **perturbations** — Knockdown/cytokine names must be gene symbols in the model's knowledge graph; drugs need SMILES and a concentration with units.
- **network** — PREP and PREDICT download from huggingface.co (weights 15.5 GB).
- **compute** — PREDICT needs one GPU with ≥ 24 GB for bf16 (process_gpu label → Cirro GPU queue). The project must allow GPU instances.
