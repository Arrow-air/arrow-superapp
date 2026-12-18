"""Remake the Mounts and guides drafts in this folder with the pinned SolidCraft CLI.

    python3 -I make_drafts.py SOLIDCRAFT_CLI OBJECTS_DIR [DRAFT.json ...]

OBJECTS_DIR holds the public STEP objects by SHA-256 (verify.py install writes them). With
draft names, only those are made (each records the SolidCraft release that made it in its format).
mounts-and-guides.json and frame.json are Caribou main's sections (the 17 Dec baseline, Julius's
STEP; remade from it on 18 Dec). The first four drafts edit its ST-MOUNT-004 battery guide:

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
  through the three regions inside it; all six guides change (2,418.858 mm3 each from Julius's
  17 Dec guide, which has a cable path of its own).
- mounts-cut-unlinked.json: the same draft after Review draft's conversion (the bridge's
  unlinkSketches): Edit Sketch, Break Link, Finish Sketch. Same bodies; the checker accepts it.

Two add parts and move them (decision d-b5c91, SolidCraft 0.67.0):

- mounts-new-part.json: a new part, ST-MOUNT-006 Bay_Plate, a 40 x 20 x 3 mm plate sketched and
  extruded in its own component under the right-back battery bay; then Unlock Contents on the
  section (its imported rigid group holds every part) and one battery guide, BatGuide_LF_N,
  moved 5 mm along x.
- mounts-more-parts.json: the same plate with a part number, turned 90 degrees about its centre;
  a 2 mm boss as a part of its own inside it; a 7th battery guide (a copy of the LF_P placement,
  100 mm along y); and a rigid joint from the plate to the RB_N guide. The rigid group stays.

Each is saved, reopened from its JSON and the reviewed STEP alone, and must have the bodies it
should: 20 for the first four, 21 and 23 for the last two.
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
# The shared battery guide's body, the LB_P placement's path as SolidCraft names its body there, the
# part Make this one independent makes of it, and the right-back guide's placement.
GUIDE = "ST-MOUNT-004-BatGuide_v4_B [ST-MOUNT-004-BatGuide_v4_B]"
LB_P = "06_Mounts_and_guides:1/ST-MOUNT-004-BatGuide_v4_B (x6)/ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]"
PART = "ST-MOUNT-004-BatGuide_v4_B [BatGuide_LB_P]"
RB_N = "ST-MOUNT-004-BatGuide_v4_B [BatGuide_RB_N]"
# Placements: LB_P 26 (turned 180 degrees about Z at y -780), RM_N 24 (identity), LF_P 28, and the
# A guide LF_N 14; components: the section 1, the B guides' group 20 and their definition 22.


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


def main(cli, objects, *only):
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

    def save(name, steps, count=20):
        if only and name not in only:
            return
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
            assert len(bodies) == count, len(bodies)
        (HERE / name).write_text(text)
        print(name, len(text), "bytes")

    def scale(component, bodies, occurrence=None):
        where = {"component": component, **({"occurrence": occurrence} if occurrence else {})}
        return [{"command": "component.activate", "params": where},
                {"command": "solid.scale", "params": {"bodies": bodies, "factor": 1.01, "about": "centre"}}]

    save("mounts-edit-all.json", scale(22, [GUIDE], 26))
    copy = GUIDE + " (2)"
    save("mounts-independent.json", [
        {"command": "component.create", "params": {"name": PART, "parent": 20, "activate": False}},
        {"command": "component.copy_bodies", "params": {"bodies": [GUIDE + " (" + LB_P + ")"], "component": PART}},
        {"command": "component.activate", "params": {"component": PART}},
        # LB_P is turned 180° about Z at y -780 and the guide's STEP offset is y +780, so the
        # copy needs W O W^-1: a move of y -780 (the bridge measures before correcting).
        {"command": "solid.move", "params": {"bodies": [copy], "name": "Restore STEP offset",
                                                "matrix": [[1, 0, 0, 0], [0, 1, 0, -780], [0, 0, 1, 0]]}},
        {"command": "selection.delete", "params": {"occurrences": [26]}},
        *scale(PART, [copy]),
    ])
    # A point on the end wall's battery-side face of the RM_N guide, which is placed at identity.
    # The face sketch's x runs along world -y and its y along z; its normal points out of the wall.
    cut = [
        {"command": "component.activate", "params": {"component": 22, "occurrence": 24, "path": [2, 21, 24]}},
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
        {"command": "sketch.edit", "params": {"sketch": doc["next_id"]}},  # the sketch: the first new id
        {"command": "sketch.break_link", "params": {"link": "j1"}},
        {"command": "sketch.finish", "params": {}},
    ])
    # The right-back battery bay runs x 114.6 to 276 and y -933 to -627 mm; its guides end at z -52.
    plate = [
        {"command": "component.create", "params": {"name": "ST-MOUNT-006-Bay_Plate", "parent": 1, "activate": True}},
        {"command": "sketch.create", "params": {"plane": "XY", "offset": "-55 mm", "name": "Bay plate sketch"}},
        {"command": "sketch.rectangle.two_point", "params": {"p0": [175, -790], "p1": [215, -770]}},
        {"command": "sketch.finish", "params": {}},
        {"command": "solid.extrude", "params": {"distance": "3 mm", "name": "Bay plate"}},
        {"command": "component.activate", "params": {"component": 0}},
    ]
    save("mounts-new-part.json", plate + [
        {"command": "component.unlock", "params": {"component": 1}},
        {"command": "occurrence.move", "params": {"occurrence": 14, "translate": [5, 0, 0]}},
    ], count=21)
    save("mounts-more-parts.json", plate + [
        {"command": "component.metadata.set", "params": {"component": "ST-MOUNT-006-Bay_Plate",
                                                        "part_number": "ST-MOUNT-006", "description": "Bay plate"}},
        {"command": "occurrence.move", "params": {"occurrence": "ST-MOUNT-006-Bay_Plate:1", "angle": "90 deg",
                                                   "axis": [0, 0, 1], "origin": [195, -780, 0]}},
        {"command": "component.create", "params": {"name": "Bay plate boss", "parent": "ST-MOUNT-006-Bay_Plate"}},
        {"command": "sketch.create", "params": {"plane": "XY", "offset": "-52 mm", "name": "Boss sketch"}},
        {"command": "sketch.rectangle.two_point", "params": {"p0": [190, -785], "p1": [200, -775]}},
        {"command": "sketch.finish", "params": {}},
        {"command": "solid.extrude", "params": {"distance": "2 mm", "name": "Boss"}},
        {"command": "component.activate", "params": {"component": 0}},
        {"command": "occurrence.copy", "params": {"occurrence": 28, "translate": [0, 100, 0]}},
        {"command": "joint.rigid_group", "params": {"occurrences": ["ST-MOUNT-006-Bay_Plate:1", RB_N]}},
    ], count=23)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
