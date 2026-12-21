# cirro-apps

Pipelines, workspace images and a portal that Salk AIRC builds for [Cirro](https://salk.cirro.bio), so Salk researchers can analyze and explore their own data there.

| Path | What |
|---|---|
| [`pipelines/spatialscape`](pipelines/spatialscape) | 10x Xenium sections to an interactive [spatialscape](https://github.com/MicTott/spatialscape) browser |
| [`pipelines/colabfold`](pipelines/colabfold) | Protein FASTA to AlphaFold2 structures (ColabFold), with a pLDDT/PAE viewer. GPU |
| [`pipelines/sleap`](pipelines/sleap) | Videos and a lab's trained SLEAP model to tracked poses (sleap-nn), with a video and skeleton viewer. GPU or CPU |
| [`pipelines/sleap-train`](pipelines/sleap-train) | A lab's SLEAP labels package to a trained pose model (sleap-nn), with training curves and accuracy per body part. GPU or CPU |
| [`pipelines/cellprofiler`](pipelines/cellprofiler) | Folders of microscope images and a lab's CellProfiler pipeline to merged per-cell measurements, with an image and histogram viewer |
| [`pipelines/cellgemma`](pipelines/cellgemma) | Control cells (.h5ad) and drugs, CRISPR knockdowns or cytokines to predicted expression changes ([CellGemma](https://huggingface.co/google/cellgemma-e4b)), with a gene and heatmap viewer. GPU |
| [`pipelines/ddalab`](pipelines/ddalab) | EEG/iEEG recordings to Delay Differential Analysis ([DDALAB](https://github.com/sdraeger/DDALAB)), with a channel by time heatmap viewer |
| [`pipelines/dnascent`](pipelines/dnascent) | Nanopore POD5 files and aligned reads to BrdU and EdU calls per read ([DNAscent](https://github.com/salk-airc/DNAscent)), with optional forks, origins and terminations. GPU or CPU |
| [`pipelines/dnascent-porec`](pipelines/dnascent-porec) | Pore-C POD5 files to BrdU and EdU calls: basecalling (Dorado), splitting at the restriction site, alignment and [DNAscent](https://github.com/salk-airc/DNAscent). GPU |
| [`workspaces/sleap`](workspaces/sleap) | The SLEAP desktop app in the browser (noVNC) for labeling and proofreading. CI publishes it as `ghcr.io/salk-airc/sleap-workspace` |
| [`portal`](portal) | [apps.salk.dev](https://apps.salk.dev): lists these apps and each signed-in user's datasets for them |
| [`process-definitions`](process-definitions) | Cirro ingest data types (DDA time series, SLEAP files), registered with `register_ingest_types.py` |

Each pipeline has a README for users and a `design-spec.md` with its Cirro contract (inputs, parameters, outputs). `cirro-config/` holds the Cirro form, input map and outputs generated from that spec.

## Pipelines

Each pipeline keeps everything it needs in its own folder: Cirro runs `pipelines/<name>/main.nf`, which sets its own containers and resources, and helper scripts in `scripts/` are passed into processes as inputs. Pipelines also run outside Cirro.

Cirro runs Nextflow 25.10.8, so test with that exact version. A newer local install can ignore `NXF_VER=25.10.8`, so check `nextflow -version` or use the release itself:

```bash
curl -fL -o nextflow-25.10.8 https://github.com/nextflow-io/nextflow/releases/download/v25.10.8/nextflow-25.10.8-dist
chmod +x nextflow-25.10.8 && ./nextflow-25.10.8 run pipelines/<name>/main.nf ...
```

Nextflow 25.10 treats a call to a script function inside a process directive (`label myFn(x) ? ...`) as an unknown directive, though newer versions accept it. Inline the expression instead.

## Viewers

A pipeline's viewer is a static React site in `pipelines/<name>/viewer`, written to the dataset as `data/index.html`. Cirro opens it from the dataset with Visualize, then Web Viewer. The built `dist/` is committed.

Viewers and the portal use [salk-ui](https://github.com/salk-airc/salk-ui) (`@salk-airc/ui`) and the shared `salk-theme` light/dark cookie. Two files are copied into every viewer and must stay identical: `src/viewer-ui.tsx` (page, header with the theme button, stat row, status line) and `src/cirro.tsx`. Only charts and other custom pictures get their own CSS.

Building needs read access to GitHub Packages. Run `gh auth refresh -s read:packages` once, then:

```bash
cd pipelines/<name>/viewer
NODE_AUTH_TOKEN=$(gh auth token) npm ci
npm run build
```

Cirro shows the viewer in an iframe sandboxed without `allow-downloads` or `allow-popups`, so download links and links that open a new tab do nothing there. `cirro.tsx` works around this. Outside Cirro, `FileLink` is a normal download link; inside, it names the file's path so people can get it from the dataset's Files list. `saveImage` and `ImageDialog` show an image in the page to right-click and save. Add `?in-cirro` to a local viewer URL to see the Cirro behavior.

## Portal

The portal signs people in with Cirro (OAuth with PKCE) and needs only `VIEW_PROJECT` and `VIEW_DATASET` ([`portal/cirro-permissions.json`](portal/cirro-permissions.json)). The apps it lists are in [`portal/src/apps.ts`](portal/src/apps.ts). It deploys as the Cloudflare Worker `cirro-portal` on the Salk AIRC account.

```bash
cd portal
NODE_AUTH_TOKEN=$(gh auth token) npm ci
npm run dev       # needs VITE_CIRRO_CLIENT_ID in .env.development.local (see .env.example)
npm run deploy    # build, then wrangler deploy to apps.salk.dev
```

## Ingest types

Each JSON file in `process-definitions/` is one Cirro custom ingest type. The script does a dry run unless you pass `--apply`, and needs a Cirro tenant admin for tenant-wide types:

```bash
pip install cirro
export CIRRO_BASE_URL=salk.cirro.bio
python register_ingest_types.py            # validate and show the plan
python register_ingest_types.py --apply    # create or update in Cirro
```
