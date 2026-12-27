"""d-d0b42: the complete Caribou deltas in the 2026-12-27 pregate (project-caribou eb6e4db).

Data only. The gate matches every full name once, in its own section, with exactly these
changed fields and (old, new) values. Grouping only avoids repeating identical deltas.
The RJX areas are the six decimal places in the decision. Remove after the upgrade.
"""

RELEASE = ("0.68.0", "0.75.0", "caribou")
DECISION = "d-d0b42"
SECTIONS = {
    "pt1.5/cad/solidcraft/avionics.json": (
        ({
            "faces": (995, 1002),
            "edges": (2810, 2831),
            "vertices": (1831, 1845),
            "face_types": (
                {"cone": 16, "cylinder": 177, "other": 3, "plane": 799},
                {"cone": 16, "cylinder": 182, "other": 3, "plane": 801},
            ),
        }, (
            "part-23-1",
        )),
        ({
            "faces": (146, 172),
            "edges": (373, 399),
            "vertices": (230, 256),
            "face_types": (
                {"cylinder": 17, "plane": 125, "sphere": 4},
                {"cylinder": 17, "plane": 151, "sphere": 4},
            ),
        }, (
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:2)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:3)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:4)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:5)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:6)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:7)",
            "POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL (04_Avionics_CMAIN:1/04_Avionics_CMAIN:2/EL-CMAIN_Assembly (x1):1/EL-CMAIN_Assembly:1/EL-PCB-003-CMAIN_PCB:1/POWERPAK-SO-8_L5.9-W4.9-P1.27-LS6.2-BL:8)",
        )),
    ),
    "pt1.5/cad/solidcraft/frame.json": (
        ({
            "faces": (180, 181),
            "edges": (536, 537),
            "vertices": (356, 358),
            "face_types": (
                {"cylinder": 120, "plane": 60},
                {"cylinder": 121, "plane": 60},
            ),
        }, (
            "ST-PLATE-003-CF_Bottom_Front_Back [CF_Bottom_Front]",
            "ST-PLATE-003-CF_Bottom_Front_Back [CF_Bottom_Front] (01_Frame:1/ST-PLATE-003-CF_Bottom_Front_Back (x2)/ST-PLATE-003-CF_Bottom_Front_Back [CF_Bottom_Back])",
        )),
        ({
            "faces": (162, 190),
            "edges": (452, 564),
            "vertices": (320, 376),
            "face_types": (
                {"cylinder": 120, "plane": 42},
                {"cylinder": 148, "plane": 42},
            ),
        }, (
            "ST-PLATE-002-CF_Top_Middle [CF_Top_Middle]",
        )),
        ({
            "faces": (182, 217),
            "edges": (508, 645),
            "vertices": (360, 430),
            "face_types": (
                {"cylinder": 130, "plane": 52},
                {"cylinder": 165, "plane": 52},
            ),
        }, (
            "ST-PLATE-001-CF_Top_Front_Back [CF_Top_Front]",
            "ST-PLATE-001-CF_Top_Front_Back [CF_Top_Front] (01_Frame:1/ST-PLATE-001-CF_Top_Front_Back (x2)/ST-PLATE-001-CF_Top_Front_Back [CF_Top_Back])",
        )),
    ),
    "pt1.5/cad/solidcraft/landing-gear.json": (
        ({
            "area_mm2": (20485.127219, 20485.101328),
        }, (
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14]",
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14] (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Mid_R])",
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14] (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Corner_RB])",
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14] (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Corner_LF])",
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14] (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Mid_L])",
            "ST-LG-011-RJX_Seat_40_20deg [ST-LG-011-RJX_Seat_40_20deg_PH_S14] (07_Landing_gear:1/ST-LG-011-RJX_Seat_40_20deg (x6)/ST-LG-011-RJX_Seat_40_20deg [LG_Seat_Corner_LB])",
        )),
    ),
    "pt1.5/cad/solidcraft/power.json": (
        ({
            "faces": (6670, 6688),
            "edges": (17185, 17188),
            "vertices": (10802, 10801),
            "face_types": (
                {"cone": 670, "cylinder": 1908, "other": 571, "plane": 3476, "sphere": 45},
                {"cone": 672, "cylinder": 1909, "other": 571, "plane": 3491, "sphere": 45},
            ),
        }, (
            "reexpressed",
            "reexpressed (03_Power:1/PW-BAT-000-Battery:2)",
            "reexpressed (03_Power:1/PW-BAT-000-Battery:3)",
            "reexpressed (03_Power:1/PW-BAT-000-Battery:4)",
            "reexpressed (03_Power:1/PW-BAT-000-Battery:5)",
            "reexpressed (03_Power:1/PW-BAT-000-Battery:6)",
        )),
        ({
            "faces": (158, 177),
            "edges": (462, 481),
            "vertices": (308, 327),
            "face_types": (
                {"cylinder": 1, "plane": 157},
                {"cylinder": 1, "plane": 176},
            ),
        }, (
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7 (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:7/EL-PCB-002-CBC_PCB:1/QFN-24_L4.0-W4.0-P0.50-BL-EP2.7:1)",
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7 (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:6/EL-PCB-002-CBC_PCB:1/QFN-24_L4.0-W4.0-P0.50-BL-EP2.7:1)",
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7 (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:5/EL-PCB-002-CBC_PCB:1/QFN-24_L4.0-W4.0-P0.50-BL-EP2.7:1)",
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7 (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:4/EL-PCB-002-CBC_PCB:1/QFN-24_L4.0-W4.0-P0.50-BL-EP2.7:1)",
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7 (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:3/EL-PCB-002-CBC_PCB:1/QFN-24_L4.0-W4.0-P0.50-BL-EP2.7:1)",
            "QFN-24_L4.0-W4.0-P0.50-BL-EP2.7",
        )),
        ({
            "faces": (162, 163),
            "edges": (480, 483),
            "vertices": (320, 322),
            "face_types": (
                {"cylinder": 27, "plane": 135},
                {"cylinder": 28, "plane": 135},
            ),
        }, (
            "CBC_PCB_copper (37) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:7/EL-PCB-002-CBC_PCB:1/CBC_PCB_copper:1)",
            "CBC_PCB_copper (37) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:6/EL-PCB-002-CBC_PCB:1/CBC_PCB_copper:1)",
            "CBC_PCB_copper (37) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:5/EL-PCB-002-CBC_PCB:1/CBC_PCB_copper:1)",
            "CBC_PCB_copper (37) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:4/EL-PCB-002-CBC_PCB:1/CBC_PCB_copper:1)",
            "CBC_PCB_copper (37) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:3/EL-PCB-002-CBC_PCB:1/CBC_PCB_copper:1)",
            "CBC_PCB_copper (37)",
        )),
        ({
            "faces": (148, 149),
            "edges": (438, 441),
            "vertices": (292, 294),
            "face_types": (
                {"cylinder": 66, "plane": 82},
                {"cylinder": 67, "plane": 82},
            ),
        }, (
            "C90D_PCB_copper (3) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:7/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (3) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:6/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (3) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:5/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (3) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:4/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (3) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:3/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (3)",
        )),
        ({
            "faces": (104, 105),
            "edges": (306, 309),
            "vertices": (204, 206),
            "face_types": (
                {"cylinder": 53, "plane": 51},
                {"cylinder": 54, "plane": 51},
            ),
        }, (
            "C90D_PCB_copper (4) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:7/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (4) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:6/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (4) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:5/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (4) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:4/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (4) (03_Power:1/EL-CBC_System_Assembly:1/03_Power:2/EL-CBC_System_Assembly (x6):1/EL-CBC_System_Assembly:3/EL-PCB-001-C90D_PCB:1/C90D_PCB_copper:1)",
            "C90D_PCB_copper (4)",
        )),
    ),
    "pt1.5/cad/solidcraft/propulsion.json": (
        ({
            "faces": (282, 290),
            "edges": (718, 738),
            "vertices": (457, 469),
            "face_types": (
                {"cone": 45, "cylinder": 134, "plane": 103},
                {"cone": 49, "cylinder": 138, "plane": 103},
            ),
        }, (
            "PW-PRO-000-Propeller (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (5):1/PW-PRO-000-Propeller:6)",
            "PW-PRO-000-Propeller (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (4):1/PW-PRO-000-Propeller:5)",
            "PW-PRO-000-Propeller (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (3):1/PW-PRO-000-Propeller:4)",
            "PW-PRO-000-Propeller (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (2):1/PW-PRO-000-Propeller:3)",
            "PW-PRO-000-Propeller (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (1):1/PW-PRO-000-Propeller:2)",
            "PW-PRO-000-Propeller",
        )),
        ({
            "edges": (6789, 6785),
            "vertices": (4032, 4028),
        }, (
            "COMPOUND (58) (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (5):1/PW-ESC-000_ESC:6/COMPOUND:1)",
            "COMPOUND (58) (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (4):1/PW-ESC-000_ESC:5/COMPOUND:1)",
            "COMPOUND (58) (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (3):1/PW-ESC-000_ESC:4/COMPOUND:1)",
            "COMPOUND (58) (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (2):1/PW-ESC-000_ESC:3/COMPOUND:1)",
            "COMPOUND (58) (02_Propulsion:1/02_Propulsion:2/PW-Propulsion_System_Assembly (x6):1/PW-Propulsion_System_Assembly (1):1/PW-ESC-000_ESC:2/COMPOUND:1)",
            "COMPOUND (58)",
        )),
    ),
}
