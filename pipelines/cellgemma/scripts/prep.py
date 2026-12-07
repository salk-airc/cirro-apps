"""Build CellGemma prompts: control cells × perturbations, in the model card's fixed template.

    python3 prep.py --perturbations perts.csv --decoder tahoe [--controls cells.h5ad --groupby cell_line]

Reads
  perturbations CSV  one row per perturbation (columns below)
  controls .h5ad     unperturbed cells, raw counts (optional). Without it, the 100 sample control
                     cells the model ships for its decoder (tahoe: A549, k562: K562) are used.
Downloads from Hugging Face (pinned revision): the decoder's files, kg_sentences.json and, without
an .h5ad, controls_sample.json.

Writes
  jobs.jsonl      one line per (control, perturbation): id, control, perturbation, prompt
  controls.npz    genes, control names, control expression and mean-shift baseline (log1p)
  decoder/        config.json, model.safetensors, mean_delta_global.json
  prep.json       what PREP did (counts, gene overlap, warnings) for the report

Perturbations CSV columns (header names are case-insensitive):
  name           required. A drug name, a gene symbol (knockdown/cytokine; join combinations with +),
                 or a label for a free-text perturbation
  type           drug | knockdown | cytokine | treatment | text   (default: drug if smiles is set, else knockdown)
  smiles         drug SMILES (type drug)
  concentration  with units, such as "0.5 uM" (type drug; a bare number is read as uM)
  text           the perturbation block itself, used as is (type text)
"""
import argparse
import csv
import json
import re
import shutil
import sys
from pathlib import Path

import numpy as np
from huggingface_hub import hf_hub_download

PREAMBLE = (
    "Examine how the single-cell sample, captured in 'Source:', responds "
    "transcriptionally to the perturbation under the stated experimental "
    "conditions. You are given the dataset-wide average prediction in 'Mean "
    "Global prediction:' and you need to predict the residual from that mean "
    "to the true final expression."
)
TOP_K = 1000
DECODERS = ['tahoe', 'l1000', 'emeraldbay', 'sciplex', 'k562', 'hepg2', 'jurkat', 'rpe1',
            'vcc', 'norman', 'parse', 'dong', 'tisch']
SAMPLE_CONTROLS = {'tahoe', 'k562'}   # decoders with cells in controls_sample.json
TYPES = {'drug', 'knockdown', 'cytokine', 'treatment', 'text'}


def fail(msg):
    print(f'ERROR: {msg}', file=sys.stderr)
    sys.exit(1)


def hub(args, filename):
    return hf_hub_download(args.model, filename, revision=args.revision)


def top_genes(v, genes, k=TOP_K):
    order = np.argsort(-v, kind='stable')
    return ' '.join(genes[i] for i in order[:k] if v[i] > 0)


def read_perturbations(path, kg):
    with open(path, newline='', encoding='utf-8-sig') as f:
        rows = list(csv.DictReader(f))
    if not rows:
        fail(f'{path} has no rows.')
    rows = [{(k or '').strip().lower(): (v or '').strip() for k, v in r.items()} for r in rows]
    if 'name' not in rows[0]:
        fail(f'{path} needs a "name" column (found: {", ".join(rows[0])}).')
    out, seen, problems = [], set(), []
    for n, r in enumerate(rows, start=2):
        name = r.get('name', '')
        if not name:
            continue
        kind = (r.get('type') or ('drug' if r.get('smiles') else 'knockdown')).lower()
        if kind not in TYPES:
            problems.append(f'line {n}: type "{kind}" is not one of {", ".join(sorted(TYPES))}')
            continue
        if kind == 'drug':
            conc = r.get('concentration', '')
            if re.fullmatch(r'[0-9.eE+-]+', conc):
                conc = f'{conc} uM'
            lines = [f'Drug name: {name}']
            if r.get('smiles'):
                lines.append(f'Drug SMILES: {r["smiles"]}')
            if conc:
                lines.append(f'Concentration: {conc}')
            text = '\n'.join(lines)
        elif kind in ('knockdown', 'cytokine'):
            parts, missing = [], []
            for g in [g.strip().upper() for g in name.split('+') if g.strip()]:
                if g in kg:
                    parts.append(f'Gene knockdown: {kg[g].strip()}' if kind == 'knockdown' else kg[g].strip())
                else:
                    missing.append(g)
            if missing:
                problems.append(f'line {n}: no knowledge-graph sentence for {", ".join(missing)} '
                                '(use an HGNC symbol, or type text)')
                continue
            text = '\n'.join(parts)
        elif kind == 'treatment':
            text = name
        else:
            text = r.get('text', '')
            if not text:
                problems.append(f'line {n}: type text needs the "text" column')
                continue
        label = name if kind != 'drug' or not r.get('concentration') else f'{name} {r["concentration"]}'
        if label in seen:
            problems.append(f'line {n}: "{label}" appears twice')
            continue
        seen.add(label)
        out.append({'label': label, 'name': name, 'type': kind, 'smiles': r.get('smiles', ''),
                    'concentration': r.get('concentration', ''), 'text': text})
    if problems:
        fail('Perturbations file problems:\n  ' + '\n  '.join(problems))
    if not out:
        fail(f'{path} has no perturbations.')
    return out


def controls_from_h5ad(args, genes):
    """Pseudobulk raw counts per group, keep the decoder's genes, library-size normalize, log1p."""
    import anndata
    # Backed mode reads X lazily; layers are not backed, so a layer means reading the file whole.
    ad = anndata.read_h5ad(args.controls, backed=None if args.layer else 'r')
    if args.layer and args.layer not in ad.layers:
        fail(f'layer "{args.layer}" is not in the .h5ad (layers: {", ".join(ad.layers) or "none"}).')
    if args.gene_column:
        if args.gene_column not in ad.var.columns:
            fail(f'gene_column "{args.gene_column}" is not a column of var '
                 f'(columns: {", ".join(map(str, ad.var.columns)) or "none"}).')
        symbols = ad.var[args.gene_column].astype(str).str.upper().to_numpy()
    else:
        symbols = np.asarray(ad.var_names.astype(str).str.upper())
    if args.groupby:
        if args.groupby not in ad.obs.columns:
            fail(f'groupby "{args.groupby}" is not a column of obs '
                 f'(columns: {", ".join(map(str, ad.obs.columns))}).')
        groups = ad.obs[args.groupby].astype(str).to_numpy()
    else:
        groups = np.array(['all cells'] * ad.n_obs)
    names = sorted(set(groups))
    if len(names) > args.max_controls:
        fail(f'{len(names)} groups in "{args.groupby}"; at most {args.max_controls} controls are allowed.')
    counts = ad.layers[args.layer] if args.layer else ad.X
    gene_idx = {g: i for i, g in enumerate(genes)}
    cols = np.array([gene_idx.get(s, -1) for s in symbols])
    keep = cols >= 0
    found = len(set(cols[keep]))
    if found < 0.3 * len(genes):
        fail(f'Only {found} of the decoder\'s {len(genes)} genes are in the .h5ad. Are var names HGNC '
             'symbols? Set gene_column if they are in another var column (such as feature_name).')
    ctrl, ncells, warnings = [], [], []
    for name in names:
        rows = np.where(groups == name)[0]
        total = np.zeros(ad.n_vars)
        for start in range(0, len(rows), 20000):   # chunks, so a backed .h5ad never loads whole
            x = counts[rows[start:start + 20000]]
            total += np.asarray(x.sum(axis=0)).ravel()
        if np.any(total < 0) or (total.size and not np.allclose(total, np.round(total))):
            warnings.append(f'{name}: values are not whole counts; set layer to the raw counts layer if there is one.')
        v = np.zeros(len(genes))
        np.add.at(v, cols[keep], total[keep])
        lib = v.sum()
        if lib <= 0:
            fail(f'Control "{name}" has no counts in the decoder\'s genes.')
        ctrl.append(np.log1p(v / lib * args.target_sum))
        ncells.append(len(rows))
    return names, np.array(ctrl, dtype=np.float32), ncells, found, warnings


def controls_from_sample(args, genes):
    path = hub(args, 'controls_sample.json')
    data = json.load(open(path))[args.decoder]
    sgenes = [g.upper() for g in data['genes']]
    x = np.array([c['expression'] for c in data['cells']], dtype=np.float64)
    # Pseudobulk the sample cells the way the card prepares controls: sum, normalize, log1p.
    total = np.expm1(x).sum(axis=0)
    v = np.zeros(len(genes))
    idx = {g: i for i, g in enumerate(genes)}
    for j, g in enumerate(sgenes):
        if g in idx:
            v[idx[g]] = total[j]
    ctrl = np.log1p(v / v.sum() * args.target_sum)
    name = f'{data.get("cell_line", args.decoder)} (model sample controls)'
    return [name], np.array([ctrl], dtype=np.float32), [len(x)], len(sgenes), []


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--perturbations', required=True)
    p.add_argument('--decoder', required=True)
    p.add_argument('--controls')
    p.add_argument('--groupby', default='')
    p.add_argument('--gene-column', default='')
    p.add_argument('--layer', default='')
    p.add_argument('--target-sum', type=float, default=1e4)
    p.add_argument('--max-controls', type=int, default=50)
    p.add_argument('--max-jobs', type=int, default=500)
    p.add_argument('--model', default='google/cellgemma-e4b')
    p.add_argument('--revision', default='main')
    args = p.parse_args()

    if args.decoder not in DECODERS:
        fail(f'decoder must be one of {", ".join(DECODERS)}.')
    if not args.controls and args.decoder not in SAMPLE_CONTROLS:
        fail(f'The {args.decoder} decoder has no sample controls; give a controls .h5ad '
             f'(or use the tahoe or k562 decoder to try the model on its sample cells).')

    out = Path('decoder')
    out.mkdir(exist_ok=True)
    for f in ('config.json', 'model.safetensors', 'mean_delta_global.json'):
        shutil.copy(hub(args, f'decoders/{args.decoder}/{f}'), out / f)
    mean_delta = {k.upper(): float(v) for k, v in json.load(open(out / 'mean_delta_global.json')).items()}
    genes = list(mean_delta)
    kg = {k.upper(): v for k, v in json.load(open(hub(args, 'kg_sentences.json'))).items()}

    perts = read_perturbations(args.perturbations, kg)
    if args.controls:
        names, ctrl, ncells, found, warnings = controls_from_h5ad(args, genes)
        source = Path(args.controls).name
    else:
        names, ctrl, ncells, found, warnings = controls_from_sample(args, genes)
        source = f'controls_sample.json ({args.decoder})'
    if len(names) * len(perts) > args.max_jobs:
        fail(f'{len(names)} controls × {len(perts)} perturbations = {len(names) * len(perts)} predictions; '
             f'the limit is {args.max_jobs} (max_jobs).')

    mean_vec = np.array([mean_delta[g] for g in genes], dtype=np.float32)
    baseline = np.maximum(0.0, ctrl + mean_vec)
    np.savez_compressed('controls.npz', genes=np.array(genes), names=np.array(names),
                        ctrl=ctrl, baseline=baseline.astype(np.float32))

    with open('jobs.jsonl', 'w') as f:
        n = 0
        for ci, cname in enumerate(names):
            source_s = top_genes(ctrl[ci], genes)
            mean_s = top_genes(baseline[ci], genes)
            for pert in perts:
                prompt = (f'{PREAMBLE}\n\n{pert["text"]}\n\nSource: {source_s}\n\n'
                          f'Mean Global prediction: {mean_s}\nTarget: ')
                f.write(json.dumps({'id': f'j{n:04d}', 'control_index': ci, 'control': cname,
                                    'perturbation': pert, 'prompt': prompt}) + '\n')
                n += 1
    json.dump({'decoder': args.decoder, 'controls_source': source, 'controls': [
        {'name': nm, 'cells': c} for nm, c in zip(names, ncells)],
        'perturbations': len(perts), 'jobs': n, 'decoder_genes': len(genes), 'genes_found': found,
        'target_sum': args.target_sum, 'model': args.model, 'revision': args.revision,
        'warnings': warnings}, open('prep.json', 'w'), indent=1)
    print(f'{n} prompts: {len(names)} control(s) × {len(perts)} perturbation(s), decoder {args.decoder}, '
          f'{found}/{len(genes)} decoder genes in the controls.')


if __name__ == '__main__':
    main()
