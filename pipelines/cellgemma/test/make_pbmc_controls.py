"""Tiny controls .h5ad for testing: 10x PBMC 3k (public, raw counts) with a coarse group per cell.

    python3 make_pbmc_controls.py test/data/pbmc3k_raw.h5ad test/data/pbmc3k-controls.h5ad

Groups come from one marker each (CD3E for T cells, CD14 or LYZ for monocytes, MS4A1 for B cells);
they are rough labels for exercising groupby, not a cell-type annotation.
"""
import sys

import anndata
import numpy as np

src, dst = sys.argv[1:3]
ad = anndata.read_h5ad(src)
x = ad.X.tocsc()
col = lambda g: np.asarray(x[:, ad.var_names.get_loc(g)].todense()).ravel()
group = np.full(ad.n_obs, 'other', dtype=object)
group[col('MS4A1') > 0] = 'B-like (MS4A1+)'
group[(col('CD14') > 0) | (col('LYZ') > 5)] = 'monocyte-like (CD14+ or LYZ high)'
group[(col('CD3E') > 0) & (col('LYZ') <= 5)] = 'T-like (CD3E+)'
ad.obs['group'] = group
ad.var_names_make_unique()
ad.write_h5ad(dst, compression='gzip')
print(ad.obs['group'].value_counts().to_string())
