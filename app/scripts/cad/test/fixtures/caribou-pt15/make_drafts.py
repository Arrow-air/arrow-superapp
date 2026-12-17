"""Remake the two Mounts and guides drafts in this folder with the pinned SolidCraft CLI.

    python3 -I make_drafts.py SOLIDCRAFT_CLI OBJECTS_DIR

OBJECTS_DIR holds the public STEP objects by SHA-256 (verify.py install writes them).
Both drafts edit the ST-MOUNT-004 battery guide of mounts-and-guides.json (Caribou main):

- mounts-edit-all.json: Edit all. The shared definition is scaled 1% through the LB_P
  placement, so all six guides change.
- mounts-independent.json: Make this one independent, as the editor bridge does it: a new
  component in the same parent, component.copy_bodies of the LB_P guide, the body-offset
  correction SolidCraft 0.66 needs (its copies leave out body_offsets), the old placement
  deleted; then only the copy is scaled.
- mounts-cut-linked.json: the pilot change (a cable path through the guide's end box, Caribou
  #76), sketched on the end wall's face the way New Sketch on a face makes it with SolidCraft's
  default "Project face edges into new sketches": the face's edges are projected into the sketch
  and saved as a link (j1), which Arrow's checker refuses. A 16 x 48 mm rectangle, cut 12.95 mm
  through the three regions inside it; all six guides change.
- mounts-cut-unlinked.json: the same draft after Review draft's conversion (the bridge's
  unlinkSketches): Edit Sketch, Break Link, Finish Sketch. Same bodies; the checker accepts it.

Each is saved, reopened from its JSON and the reviewed STEP alone, and must keep 20 bodies.
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

HERE = Path(__file__).resolve().parent
GUIDE = "ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]"
LB_P = "06_Mounts_and_guides:1/ST-MOUNT-004-BatGuide_v4_B (x6):1/ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]:1"
PART = "ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]"


def layout(doc):
    """The source layout: one top-level field per line, one feature or parameter per line."""
    def stable(value):
        return json.dumps(value, sort_keys=True, separators=(", ", ": "))
    lines = []
    for key in sorted(doc):
        value = doc[key]
        raw = stable(value)
        if key in ("features", "params") and value:
            raw = "[\n    " + ",\n    ".join(stable(v) for v in value) + "\n  ]"
        lines.append("  " + json.dumps(key) + ": " + raw)
    return "{\n" + ",\n".join(lines) + "\n}\n"


def main(cli, objects):
    source = (HERE / "mounts-and-guides.json").read_bytes()
    doc = json.loads(source)
    key = re.fullmatch(r"blobs/([0-9a-f]{64})\.step", doc["features"][0]["step_blob"])[1]
    blob = (Path(objects) / key).read_bytes()
    assert hashlib.sha256(blob).hexdigest() == key

    def package(raw, path):
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("document.json", raw)
            z.writestr("blobs/" + key + ".step", blob)
            z.writestr("container.json", '{"format":"solidcraft-container/1"}')
        return path

    def save(name, steps):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            (work / "steps.json").write_text(json.dumps(steps))
            subprocess.run([cli, "run", work / "steps.json", "--in", package(source, work / "in.sc"),
                            "--save", work / "out.sc", "--quiet"], check=True)
            with zipfile.ZipFile(work / "out.sc") as z:
                assert not [n for n in z.namelist() if n.startswith("blobs/") and key not in n], "new geometry"
                draft = json.loads(z.read("document.json"))
            draft["name"] = doc["name"]  # the bridge keeps the section's own name
            text = layout(draft)
            subprocess.run([cli, "eval", package(text, work / "reopen.sc"), "--quiet", "--json-out",
                            work / "report.json"], check=True)
            bodies = json.loads((work / "report.json").read_bytes())["bodies"]
            assert len(bodies) == 20, len(bodies)
        (HERE / name).write_text(text)
        print(name, len(text), "bytes")

    def scale(component, bodies, occurrence=None):
        where = {"component": component, **({"occurrence": occurrence} if occurrence else {})}
        return [{"command": "component.activate", "params": where},
                {"command": "solid.scale", "params": {"bodies": bodies, "factor": 1.01, "about": "centre"}}]

    save("mounts-edit-all.json", scale(22, [GUIDE], 29))
    copy = GUIDE + " (2)"
    save("mounts-independent.json", [
        {"command": "component.create", "params": {"name": PART, "parent": 20, "activate": False}},
        {"command": "component.copy_bodies", "params": {"bodies": [GUIDE + " (" + LB_P + ")"], "component": PART}},
        {"command": "component.activate", "params": {"component": PART}},
        # LB_P is turned 180° about Z at y -780 and the guide's STEP offset is y +780, so the
        # copy needs W O W^-1: a move of y -780 (the bridge measures before correcting).
        {"command": "solid.move", "params": {"bodies": [copy], "name": "Restore STEP offset",
                                                "matrix": [[1, 0, 0, 0], [0, 1, 0, -780], [0, 0, 1, 0]]}},
        {"command": "selection.delete", "params": {"occurrences": [29]}},
        *scale(PART, [copy]),
    ])
    # A point on the end wall's battery-side face of the RM_N guide, which is placed at identity.
    # The face sketch's x runs along world -y and its y along z; its normal points out of the wall.
    cut = [
        {"command": "component.activate", "params": {"component": 22, "occurrence": 25, "path": [2, 21, 25]}},
        {"command": "sketch.create", "params": {"plane": {"face": [252.7, -105, 0]}, "project_edges": True,
                                                "name": "Cable path opening sketch"}},
        {"command": "sketch.rectangle.two_point", "params": {"p0": [96.4, -24], "p1": [112.4, 24]}},
        {"command": "sketch.finish", "params": {}},
        {"command": "solid.extrude", "params": {"distance": "12.95 mm", "operation": "cut", "direction": "negative",
                                               "name": "Cable path opening",
                                               "profiles": [{"point": [110.4, 0]}, {"point": [105, 0]}, {"point": [98.9, 0]}]}},
        {"command": "component.activate", "params": {"component": 0}},
    ]
    save("mounts-cut-linked.json", cut)
    save("mounts-cut-unlinked.json", cut + [
        {"command": "sketch.edit", "params": {"sketch": 45}},
        {"command": "sketch.break_link", "params": {"link": "j1"}},
        {"command": "sketch.finish", "params": {}},
    ])


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
