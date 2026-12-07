"""Run CellGemma on PREP's prompts, then the decoder: ranked residual genes → expression and LFC.

    python3 predict.py jobs.jsonl controls.npz decoder/ --model <dir or HF id> [--samples 1]

Stage 1 (CellGemma, GPU) samples `samples` ranked +GENE/-GENE lists per prompt with the model card's
settings (temperature 0.7, up to 8192 new tokens). Stage 2 (the dataset's ExpressionDecoder, CPU)
turns each list into predicted expression; predictions are averaged over the samples.

Writes
  predictions.jsonl  per job: the generated text of every sample, parsed up/down genes, tokens, time
  expr.npy, lfc.npy  jobs × genes, predicted log1p expression and LFC vs the control (sample mean)
  lfc_sd.npy         jobs × genes, standard deviation of the LFC across samples (0 for one sample)
  run.json           versions, device, timing
"""
import argparse
import json
import platform
import time
from pathlib import Path

import numpy as np
import safetensors.torch
import torch
from torch import nn

TASK_ONE_HOT = [0.0] * 7 + [1.0]   # the mean_global residual task


class ExpressionDecoder(nn.Module):
    """The model card's MLP decoder (decoders/<dataset>/), unchanged."""

    def __init__(self, input_dim, hidden_dims, max_exp_arg=88.0):
        super().__init__()
        self.input_dim = input_dim
        self.max_exp_arg = max_exp_arg
        self.bn0 = nn.BatchNorm1d(input_dim + 1)
        layers, d = [self.bn0], input_dim + 1
        for h in hidden_dims:
            layers += [nn.Linear(d, h), nn.ReLU()]
            d = h
        self.mlp = nn.Sequential(*layers, nn.Linear(d, 1))

    def forward(self, features, control_expression):
        eps, ctrl = 1e-6, control_expression.view(-1, 1)
        x = self.mlp(torch.cat([features, ctrl], dim=1))
        ctrl_safe = ctrl - torch.where(x >= 0, eps, -eps)
        exp_term = (x / ctrl_safe).clamp(max=self.max_exp_arg)
        neg_delta = ctrl_safe * (torch.exp(exp_term) - 1.0)
        return torch.where(x > 0, x, neg_delta) + eps


def load_decoder(folder):
    cfg = json.load(open(Path(folder) / 'config.json'))
    dec = ExpressionDecoder(cfg['input_dim'], cfg['hidden_dims'])
    dec.load_state_dict(safetensors.torch.load_file(str(Path(folder) / 'model.safetensors')))
    return dec.eval()


def parse(text, gene_to_idx):
    """+GENE / -GENE tokens in rank order, known genes only, each gene once."""
    up, down, seen = [], [], set()
    for t in text.split():
        if len(t) < 2 or t[0] not in '+-':
            continue
        g = t[1:].upper()
        if g in gene_to_idx and g not in seen:
            seen.add(g)
            (up if t[0] == '+' else down).append(g)
    return up, down


def reconstruct(up, down, gene_to_idx, baseline, decoder):
    residual = np.zeros_like(baseline)
    if up or down:
        feats, ctrl_vals, idxs = [], [], []
        for is_up, lst in ((1.0, up), (0.0, down)):
            for rank, g in enumerate(lst):
                i = gene_to_idx[g]
                feats.append([is_up, float(rank), float(len(up)), float(len(down))] + TASK_ONE_HOT)
                ctrl_vals.append(baseline[i])
                idxs.append(i)
        with torch.no_grad():
            d = decoder(torch.tensor(feats, dtype=torch.float32), torch.tensor(ctrl_vals, dtype=torch.float32))
        residual[idxs] = d.numpy().ravel()
    return baseline + residual


def pick_device(want):
    if want != 'auto':
        return want
    if torch.cuda.is_available():
        return 'cuda'
    if torch.backends.mps.is_available():
        return 'mps'
    return 'cpu'


def main():
    p = argparse.ArgumentParser()
    p.add_argument('jobs')
    p.add_argument('controls')
    p.add_argument('decoder')
    p.add_argument('--model', default='google/cellgemma-e4b')
    p.add_argument('--revision', default='main')
    p.add_argument('--samples', type=int, default=1)
    p.add_argument('--temperature', type=float, default=0.7)
    p.add_argument('--max-new-tokens', type=int, default=8192)
    p.add_argument('--precision', choices=['bf16', '4bit'], default='bf16')
    p.add_argument('--device', default='auto')
    p.add_argument('--seed', type=int, default=0)
    args = p.parse_args()

    from transformers import AutoModelForCausalLM, AutoTokenizer
    import transformers

    jobs = [json.loads(line) for line in open(args.jobs)]
    c = np.load(args.controls)
    genes = [str(g) for g in c['genes']]
    gene_to_idx = {g: i for i, g in enumerate(genes)}
    ctrl, baseline = c['ctrl'], c['baseline']
    decoder = load_decoder(args.decoder)

    device = pick_device(args.device)
    t0 = time.time()
    kw = {'revision': args.revision}
    tok = AutoTokenizer.from_pretrained(args.model, **kw)
    if args.precision == '4bit':
        from transformers import BitsAndBytesConfig
        kw['quantization_config'] = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_compute_dtype=torch.bfloat16)
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype=torch.bfloat16, device_map={'': device}, **kw).eval()
    load_s = time.time() - t0
    gpu = torch.cuda.get_device_name(0) if device == 'cuda' else device
    print(f'Loaded {args.model} on {gpu} ({args.precision}) in {load_s:.0f} s', flush=True)

    eot = tok.convert_tokens_to_ids('<turn|>')
    eos = [tok.eos_token_id, eot]
    torch.manual_seed(args.seed)

    expr_all = np.zeros((len(jobs), len(genes)), dtype=np.float32)
    lfc_all = np.zeros_like(expr_all)
    sd_all = np.zeros_like(expr_all)
    total_tokens, gen_s = 0, 0.0
    with open('predictions.jsonl', 'w') as out:
        for j, job in enumerate(jobs):
            ci = job['control_index']
            inputs = tok(f"<bos><|turn>user\n{job['prompt']}<turn|>\n<|turn>model\n",
                         return_tensors='pt', add_special_tokens=False).to(model.device)
            n_in = inputs['input_ids'].shape[1]
            t1 = time.time()
            with torch.no_grad():
                seqs = model.generate(**inputs, max_new_tokens=args.max_new_tokens, do_sample=True,
                                      temperature=args.temperature, num_return_sequences=args.samples,
                                      pad_token_id=tok.pad_token_id, eos_token_id=eos)
            secs = time.time() - t1
            gen_s += secs
            samples, exprs = [], []
            for s in seqs:
                new = s[n_in:]
                ids = new.tolist()
                ended = any(i in eos for i in ids)
                n_new = next((k for k, i in enumerate(ids) if i in eos), len(ids))
                text = tok.decode(new[:n_new], skip_special_tokens=True).strip()
                up, down = parse(text, gene_to_idx)
                exprs.append(reconstruct(up, down, gene_to_idx, baseline[ci], decoder))
                samples.append({'text': text, 'up': up, 'down': down, 'tokens': n_new, 'finished': ended})
                total_tokens += n_new
            e = np.mean(exprs, axis=0)
            lfcs = np.array(exprs) - ctrl[ci]
            expr_all[j], lfc_all[j], sd_all[j] = e, lfcs.mean(axis=0), lfcs.std(axis=0)
            out.write(json.dumps({'id': job['id'], 'prompt_tokens': n_in, 'seconds': round(secs, 2),
                                  'samples': samples}) + '\n')
            out.flush()
            print(f'[{j + 1}/{len(jobs)}] {job["control"]} | {job["perturbation"]["label"]}: '
                  f'{sum(x["tokens"] for x in samples)} tokens in {secs:.0f} s, '
                  f'{len(samples[0]["up"])} up / {len(samples[0]["down"])} down (first sample)', flush=True)

    np.save('expr.npy', expr_all)
    np.save('lfc.npy', lfc_all)
    np.save('lfc_sd.npy', sd_all)
    json.dump({'device': gpu, 'precision': args.precision, 'samples': args.samples,
               'temperature': args.temperature, 'max_new_tokens': args.max_new_tokens, 'seed': args.seed,
               'model': args.model, 'revision': args.revision, 'load_seconds': round(load_s, 1),
               'generate_seconds': round(gen_s, 1), 'generated_tokens': total_tokens,
               'torch': torch.__version__, 'transformers': transformers.__version__,
               'python': platform.python_version()}, open('run.json', 'w'), indent=1)


if __name__ == '__main__':
    main()
