"""Build the outputs and the viewer's files from PREP and PREDICT.

    python3 report.py --title "CellGemma predictions" [--top 50]

Reads (working directory): jobs.jsonl, controls.npz, prep.json, predictions.jsonl, expr.npy,
lfc.npy, lfc_sd.npy, run.json.

Writes
  index.json                   the run and one entry per prediction (control × perturbation)
  view/<id>.json               per prediction: top up/down genes by predicted LFC, the model's ranked
                               residual genes, and every sample's raw text
  compare.json                 genes × predictions LFC for the most-changed genes, for the heatmap
  predictions.h5ad             AnnData: predictions × genes, X = predicted log1p expression,
                               layers lfc and lfc_sd; obs control/perturbation; uns controls
  tables/predicted_lfc.csv     genes × predictions, predicted LFC vs the control
  tables/predicted_expression.csv  genes × predictions, predicted log1p expression
  tables/top_genes.csv         long table: prediction, direction, rank, gene, LFC, SD, control, predicted
  raw/prompts.jsonl, raw/predictions.jsonl   the exact prompts and generated text
"""
import argparse
import csv
import json
import shutil
from pathlib import Path

import numpy as np

COMPARE_GENES = 60


def r(v, n=4):
    return None if v is None or not np.isfinite(v) else round(float(v), n)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--title', default='CellGemma predictions')
    p.add_argument('--top', type=int, default=50)
    args = p.parse_args()

    jobs = [json.loads(line) for line in open('jobs.jsonl')]
    preds = {d['id']: d for d in (json.loads(line) for line in open('predictions.jsonl'))}
    prep, run = json.load(open('prep.json')), json.load(open('run.json'))
    c = np.load('controls.npz')
    genes = [str(g) for g in c['genes']]
    ctrl, baseline = c['ctrl'], c['baseline']
    expr, lfc, sd = np.load('expr.npy'), np.load('lfc.npy'), np.load('lfc_sd.npy')

    for d in ('view', 'tables', 'raw'):
        Path(d).mkdir(exist_ok=True)
    shutil.copy('jobs.jsonl', 'raw/prompts.jsonl')
    shutil.copy('predictions.jsonl', 'raw/predictions.jsonl')

    labels = [f'{j["control"]} | {j["perturbation"]["label"]}' for j in jobs]
    entries, top_rows = [], []
    for k, job in enumerate(jobs):
        pr = preds[job['id']]
        ci = job['control_index']
        row = lfc[k]
        order = np.argsort(row)
        ups = [i for i in order[::-1][:args.top] if row[i] > 0]
        downs = [i for i in order[:args.top] if row[i] < 0]
        s0 = pr['samples'][0]
        rank_of = {g: n + 1 for n, g in enumerate(s0['up'])}
        rank_of.update({g: -(n + 1) for n, g in enumerate(s0['down'])})

        def gene_rows(idx, direction):
            out = []
            for n, i in enumerate(idx, start=1):
                g = genes[i]
                rec = {'gene': g, 'lfc': r(row[i]), 'sd': r(sd[k, i]), 'control': r(ctrl[ci, i]),
                       'predicted': r(expr[k, i]), 'modelRank': rank_of.get(g)}
                out.append(rec)
                top_rows.append([labels[k], direction, n, g, rec['lfc'], rec['sd'], rec['control'], rec['predicted']])
            return out

        view = {'id': job['id'], 'up': gene_rows(ups, 'up'), 'down': gene_rows(downs, 'down'),
                'modelUp': s0['up'][:200], 'modelDown': s0['down'][:200],
                'perturbationText': job['perturbation']['text'],
                'samples': [{'text': s['text'], 'tokens': s['tokens'], 'finished': s['finished']}
                            for s in pr['samples']]}
        json.dump(view, open(f'view/{job["id"]}.json', 'w'))
        entries.append({
            'id': job['id'], 'control': job['control'], 'perturbation': job['perturbation']['label'],
            'type': job['perturbation']['type'], 'view': f'view/{job["id"]}.json',
            'upGenes': len(s0['up']), 'downGenes': len(s0['down']),
            'tokens': sum(s['tokens'] for s in pr['samples']),
            'finished': all(s['finished'] for s in pr['samples']), 'seconds': pr['seconds'],
            'meanAbsLfc': r(float(np.mean(np.abs(row)))), 'topUp': [genes[i] for i in ups[:5]],
            'topDown': [genes[i] for i in downs[:5]]})

    # Heatmap: the genes with the largest |LFC| anywhere, ranked by their largest |LFC|.
    peak = np.abs(lfc).max(axis=0)
    pick = [i for i in np.argsort(-peak)[:COMPARE_GENES] if peak[i] > 0]
    json.dump({'genes': [genes[i] for i in pick], 'predictions': [e['id'] for e in entries],
               'labels': labels, 'lfc': [[r(lfc[k, i], 3) for i in pick] for k in range(len(jobs))]},
              open('compare.json', 'w'))

    def table(path, m):
        with open(path, 'w', newline='') as f:
            w = csv.writer(f)
            w.writerow(['gene', *labels])
            for i, g in enumerate(genes):
                w.writerow([g, *(f'{m[k, i]:.5g}' for k in range(len(jobs)))])
    table('tables/predicted_lfc.csv', lfc)
    table('tables/predicted_expression.csv', expr)
    with open('tables/top_genes.csv', 'w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['prediction', 'direction', 'rank', 'gene', 'lfc', 'lfc_sd', 'control_log1p', 'predicted_log1p'])
        w.writerows(top_rows)

    import anndata
    import pandas as pd
    obs = pd.DataFrame({'control': [j['control'] for j in jobs],
                        'perturbation': [j['perturbation']['label'] for j in jobs],
                        'perturbation_type': [j['perturbation']['type'] for j in jobs],
                        'generated_tokens': [e['tokens'] for e in entries],
                        'finished': [e['finished'] for e in entries]},
                       index=[j['id'] for j in jobs])
    ad = anndata.AnnData(X=expr.astype(np.float32), obs=obs, var=pd.DataFrame(index=genes),
                         layers={'lfc': lfc.astype(np.float32), 'lfc_sd': sd.astype(np.float32)})
    ad.uns['controls'] = {'names': [str(n) for n in c['names']], 'log1p': ctrl.astype(np.float32),
                          'mean_shift_baseline': baseline.astype(np.float32)}
    ad.uns['cellgemma'] = json.dumps({'prep': prep, 'run': run})
    ad.write_h5ad('predictions.h5ad', compression='gzip')

    settings = {
        'Decoder': prep['decoder'], 'Controls': prep['controls_source'],
        'Samples per prediction': run['samples'], 'Temperature': run['temperature'],
        'Max new tokens': run['max_new_tokens'], 'Precision': run['precision'], 'Device': run['device'],
        'Model': f'{run["model"].rstrip("/").split("/")[-1]} @ {str(prep["revision"])[:8]}',
    }
    json.dump({'title': args.title, 'settings': settings, 'controls': prep['controls'],
               'warnings': prep['warnings'], 'genes': len(genes),
               'generateSeconds': run['generate_seconds'], 'generatedTokens': run['generated_tokens'],
               'versions': {'torch': run['torch'], 'transformers': run['transformers']},
               'predictions': entries}, open('index.json', 'w'), indent=1)
    print(f'{len(entries)} predictions, {len(genes)} genes.')


if __name__ == '__main__':
    main()
