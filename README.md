# cirro-apps

Tools the Salk AIRC builds for [Cirro](https://salk.cirro.bio): pipelines, workspace images and apps
that let Salk researchers explore and analyze their own data.

| Path | What | Kind |
|---|---|---|
| [`pipelines/spatialscape`](pipelines/spatialscape) | 10x Xenium sections → interactive [spatialscape](https://github.com/MicTott/spatialscape) browser | Nextflow pipeline |
| [`pipelines/colabfold`](pipelines/colabfold) | Protein FASTA → AlphaFold2 structures (ColabFold) with an interactive pLDDT/PAE viewer | Nextflow pipeline (GPU) |
| [`pipelines/sleap`](pipelines/sleap) | Videos + a lab's trained SLEAP model → tracked poses (sleap-nn) with a video/skeleton viewer | Nextflow pipeline (GPU or CPU) |
| [`pipelines/sleap-train`](pipelines/sleap-train) | A lab's SLEAP labels package → trained pose model (sleap-nn) with training curves and accuracy per body part | Nextflow pipeline (GPU or CPU) |
| [`workspaces/sleap`](workspaces/sleap) | The SLEAP desktop app in the browser (noVNC) for labeling and proofreading, no install | Workspace image |
| [`pipelines/cellprofiler`](pipelines/cellprofiler) | Folders of microscope images + a lab's CellProfiler pipeline → merged per-cell measurements with an image/histogram viewer | Nextflow pipeline |
| [`pipelines/cellgemma`](pipelines/cellgemma) | Control cells (.h5ad) + drugs, CRISPR knockdowns or cytokines → predicted expression changes ([CellGemma](https://huggingface.co/google/cellgemma-e4b)) with a gene/heatmap viewer | Nextflow pipeline (GPU) |
| [`pipelines/ddalab`](pipelines/ddalab) | EEG/iEEG recordings → Delay Differential Analysis ([DDALAB](https://github.com/sdraeger/DDALAB)) with a channel × time heatmap viewer | Nextflow pipeline |

## Layout

```
pipelines/<name>/      Nextflow (or WDL) pipeline, runnable outside Cirro too
  main.nf              entrypoint Cirro runs (pipelines/<name>/main.nf)
  scripts/             helper scripts, passed into processes as inputs
  cirro-config/        Cirro form, input map, outputs (generated from design-spec.md)
  design-spec.md       the pipeline's Cirro contract: inputs, parameters, outputs
workspaces/<name>/     custom Cirro workspace images (Dockerfile + docs)
apps/<name>/           OAuth apps that sign in with Cirro
```

Pipelines keep everything they need inside their own folder: containers and resources are set in
`main.nf`, not a root `nextflow.config`, so many pipelines can share this repo.

Cirro runs pipelines with **Nextflow 25.10.8**. Test with that exact version. `NXF_VER=25.10.8` can be
ignored by a newer local install, so check `nextflow -version`, or use the release itself:

```bash
curl -fL -o nextflow-25.10.8 https://github.com/nextflow-io/nextflow/releases/download/v25.10.8/nextflow-25.10.8-dist
chmod +x nextflow-25.10.8 && ./nextflow-25.10.8 run pipelines/<name>/main.nf ...
```

25.10 treats a call to a script function inside a process directive (`label myFn(x) ? ...`) as an unknown
directive; newer Nextflow accepts it. Inline the expression instead.

## Viewers

A pipeline's viewer is a static React site (`pipelines/<name>/viewer`) written to the dataset as
`data/index.html`; Cirro opens it with **Visualize → Web Viewer**. The built `dist/` is committed.

**Look:** every viewer uses [salk-ui](https://github.com/salk-airc/salk-ui) (`@salk-airc/ui`, the
salk.sh sites' Tailwind theme and components) and the shared `salk-theme` light/dark cookie. Two files
are copied into every viewer and must stay identical: `src/viewer-ui.tsx` (page, header with the theme
button, stat row, status line) and `src/cirro.tsx` (below). Only charts and other custom pictures get
their own CSS.

**Building** needs read access to GitHub Packages, once: `gh auth refresh -s read:packages`, then

```bash
cd pipelines/<name>/viewer
NODE_AUTH_TOKEN=$(gh auth token) npm ci
npm run build
```

**Inside Cirro** the page runs in an iframe sandboxed without `allow-downloads` or `allow-popups`, so
download links and links that open a new tab do nothing. `cirro.tsx` handles that: `FileLink` is a
normal download link outside Cirro and, inside it, names the file's path in the dataset so people can
get it from the dataset's **Files** list; `saveImage` and `ImageDialog` show an image in the page to
right-click and save. Add `?in-cirro` to a local viewer URL to see the Cirro behavior.
