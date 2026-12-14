#!/usr/bin/env python3
"""Register Cirro custom ingest data types from JSON definitions.

Each *.json file in process-definitions/ is one CustomProcessInput
(camelCase keys, as the Cirro API uses). Dry run by default.

    pip install cirro
    export CIRRO_BASE_URL=salk.cirro.bio
    python register_ingest_types.py            # validate and show the plan
    python register_ingest_types.py --apply    # create or update in Cirro

Auth: with no saved config the SDK opens a device-code login in your
browser (your own Cirro account, which must be a tenant admin for
tenant-wide types). For CI, set CIRRO_CLIENT_ID / CIRRO_CLIENT_SECRET
from a secret store and pass --client-creds.
"""
import argparse
import json
import re
import sys
from pathlib import Path

from cirro_api_client.v1.models import CreateResponse, CustomProcessInput, Executor

DEFAULT_DIR = Path(__file__).parent / "process-definitions"


def load(path: Path) -> CustomProcessInput:
    raw = json.loads(path.read_text())
    proc = CustomProcessInput.from_dict(raw)
    if proc.executor != Executor.INGEST:
        raise ValueError(f"{path.name}: executor must be INGEST")
    for rule in proc.file_mapping_rules or []:
        for pat in rule.file_name_patterns:
            # Cirro uses Java regex; Python spells named groups (?P<name>).
            rx = re.compile(re.sub(r"\(\?<(?=[A-Za-z])", "(?P<", pat.sample_matching_pattern))
            if not rx.fullmatch(pat.example_name):
                raise ValueError(f"{path.name}: pattern {pat.sample_matching_pattern!r} "
                                 f"does not match its example {pat.example_name!r}")
    return proc


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", type=Path, default=DEFAULT_DIR)
    ap.add_argument("--apply", action="store_true", help="write to Cirro (default: dry run)")
    ap.add_argument("--client-creds", action="store_true",
                    help="authenticate with CIRRO_CLIENT_ID/CIRRO_CLIENT_SECRET")
    ap.add_argument("--only", nargs="*", help="process ids to include")
    args = ap.parse_args()

    procs = [load(p) for p in sorted(args.dir.glob("*.json"))]
    if args.only:
        procs = [p for p in procs if p.id in args.only]
    for p in procs:
        rules = ", ".join(r.description for r in p.file_mapping_rules or [])
        print(f"OK  {p.id}  ({p.name})  rules: {rules}  tenant-wide={p.is_tenant_wide}")

    if not args.apply:
        print("\nDry run only. Re-run with --apply to register.")
        return

    from cirro.cirro_client import CirroApi
    auth = None
    if args.client_creds:
        import os
        from cirro.auth.client_creds import ClientCredentialsAuth
        from cirro.config import AppConfig
        auth = ClientCredentialsAuth(os.environ["CIRRO_CLIENT_ID"], os.environ["CIRRO_CLIENT_SECRET"],
                                     auth_endpoint=AppConfig().auth_endpoint)
    cirro = CirroApi(auth_info=auth, user_agent="salk-airc ingest-type registration")

    existing = {p.id for p in cirro.processes.list(process_type=Executor.INGEST, include_archived=True)}
    for p in procs:
        if p.id in existing:
            cirro.processes.update_custom_process(p.id, p)
            print(f"updated {p.id}")
        else:
            # The SDK returns 400/401 errors instead of raising them.
            res = cirro.processes.create_custom_process(p)
            if not isinstance(res, CreateResponse):
                sys.exit(f"failed {p.id}: {res}")
            print(f"created {p.id}")


if __name__ == "__main__":
    sys.exit(main())
