#!/usr/bin/env bash
# Downloads 10x PBMC 3k (raw counts, 5.6 MB, as distributed by scanpy) into test/data/ and adds a
# coarse group column. Needs python3 with anndata.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data
[ -f data/pbmc3k_raw.h5ad ] || curl -fL -o data/pbmc3k_raw.h5ad https://falexwolf.de/data/pbmc3k_raw.h5ad
python3 make_pbmc_controls.py data/pbmc3k_raw.h5ad data/pbmc3k-controls.h5ad
