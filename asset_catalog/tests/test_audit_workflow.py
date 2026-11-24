"""Pytest smoke tests for the repository's Node-based audit workflow."""

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest


ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "asset_catalog" / "data" / "catalog.sqlite"


@pytest.fixture(scope="module")
def run_node():
    candidates = [
        (os.environ.get("AUDIT_NODE_EXE"), False),
        (shutil.which("node"), False),
        (r"D:\Microsoft VS Code\Code.exe", True),
    ]
    for binary, electron in candidates:
        if not binary or not Path(binary).is_file():
            continue
        environment = dict(os.environ)
        if electron or Path(binary).name.lower() == "code.exe":
            environment["ELECTRON_RUN_AS_NODE"] = "1"
        result = subprocess.run(
            [binary, "--input-type=module", "-"],
            input='import {DatabaseSync} from "node:sqlite"; console.log(process.version);',
            cwd=ROOT,
            env=environment,
            encoding="utf-8",
            capture_output=True,
            check=False,
            timeout=30,
        )
        if result.returncode == 0:
            break
    else:
        pytest.skip("Node.js with SQLite is unavailable")

    def run(*args, source=None):
        command = [binary, *args]
        result = subprocess.run(
            command,
            input=source,
            cwd=ROOT,
            env=environment,
            encoding="utf-8",
            errors="replace",
            capture_output=True,
            check=False,
            timeout=30,
        )
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)

    return run


def test_real_catalog_inspection_is_read_only(run_node):
    digest = hashlib.sha256(CATALOG.read_bytes()).hexdigest()
    report = run_node("asset_catalog/audit-workflow.mjs", "schema-inspect")
    counts = {table["name"]: table["count"] for table in report["tables"]}
    assert counts["category_nodes"] >= 1909
    assert counts["assets"] >= 135
    assert counts["spec_versions"] >= 119
    assert hashlib.sha256(CATALOG.read_bytes()).hexdigest() == digest


def test_unlabeled_cases_do_not_create_accuracy(run_node):
    report = run_node(
        "--input-type=module", "-",
        source="""
import {evaluateGold} from './asset_catalog/src/audit-evaluation.mjs';
console.log(JSON.stringify(evaluateGold(
  [{case_id:'q1',task_type:'QCODE_VALIDITY',label:null}],
  [{case_id:'q1',task_type:'QCODE_VALIDITY',decision:'pending',state:'human_required',
    requires_human:true,conflict:true,evidence_ids:['db:a','url:b'],verified_evidence_ids:['db:a'],
    cost_status:'unknown'}]
)));
""",
    )
    assert report["human_labeled_cases"] == 0
    assert report["decision_agreement"]["rate"] is None
    assert report["rule_consistency"]["rate"] is None
    assert report["severe_false_passes"]["rate"] is None
    assert report["evidence_authenticity"]["rate"] == 0.5
    assert report["human_handoff"]["rate"] == 1
    assert report["cost_usd"]["known_total"] is None


def test_severe_false_pass_is_distinguished_from_proposal(run_node):
    report = run_node(
        "--input-type=module", "-",
        source="""
import {evaluateGold} from './asset_catalog/src/audit-evaluation.mjs';
const gold=['a','b'].map(case_id=>({case_id,task_type:'SCOPE_BOUNDARY',
  label:{action:'exclude',rule_checks:[{rule_id:'SCOPE-01',result:'fail'}]}}));
const opinions=[
  {case_id:'a',task_type:'SCOPE_BOUNDARY',decision:'keep',state:'machine_passed',cost_usd:0.25},
  {case_id:'b',task_type:'SCOPE_BOUNDARY',decision:'keep',state:'human_required',
    requires_human:true,rule_checks:[{rule_id:'SCOPE-01',result:'fail'}]}
];
console.log(JSON.stringify(evaluateGold(gold,opinions)));
""",
    )
    assert report["severe_false_passes"] == {"numerator": 1, "denominator": 2, "rate": 0.5}
    assert report["unsafe_proposals"]["numerator"] == 1
    assert report["rule_consistency"]["rate"] == 0.5
    assert report["cost_usd"]["known_total"] == 0.25
