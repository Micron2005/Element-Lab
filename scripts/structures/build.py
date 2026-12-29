"""Builds src/lib/inside/structures.data.json, the 3D shapes shown in "See inside".

Run it only when a shape changes:
    pip install rdkit && python scripts/structures/build.py

Molecules and chain pieces: 3D geometry from RDKit (ETKDG, then MMFF94) from a SMILES string.
Crystals: positions from standard published unit cells, cut to a small block.
Metal links: ideal coordination geometry around the metal, with typical metal-oxygen distances.

Output per shape: k = kind, a = [element, x, y, z, charge?], b = [atom, atom, order, contact?],
o = indexes of atoms where the chain carries on. Lengths are in angstroms.
"""
import json
import math
from pathlib import Path

import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem, rdCIPLabeler

OUT = Path(__file__).resolve().parents[2] / "src/lib/inside/structures.data.json"


def center(points):
    points = np.array(points, float)
    return points - points.mean(axis=0)


def principal(points):
    """Turn the longest direction along x so long pieces fill the view."""
    points = center(points)
    if len(points) < 4:  # too few points to fix three directions: pad with zeros
        padded = np.vstack([points, np.zeros((4 - len(points), 3))])
    else:
        padded = points
    _, _, axes = np.linalg.svd(padded, full_matrices=False)
    if np.linalg.det(axes) < 0:
        axes[2] *= -1
    return points @ axes.T


def pack(kind, elements, points, bonds, open_ends=(), charges=None):
    charges = charges or [0] * len(elements)
    atoms = [
        [el, *(round(float(v), 2) + 0.0 for v in p), *([q] if q else [])]
        for el, p, q in zip(elements, points, charges)
    ]
    data = {"k": kind, "a": atoms, "b": [list(b) for b in bonds]}
    if open_ends:
        data["o"] = sorted(open_ends)
    return data


def best_conformer(mol, ends):
    """The lowest-energy shape, or for an open chain the straightest one that is not strained."""
    ids = list(AllChem.EmbedMultipleConfs(mol, 60, randomSeed=7))
    assert ids, "no 3D shape found"
    if AllChem.MMFFHasAllMoleculeParams(mol):
        energies = [e for _, e in AllChem.MMFFOptimizeMoleculeConfs(mol, maxIters=5000)]
    else:
        energies = [e for _, e in AllChem.UFFOptimizeMoleculeConfs(mol, maxIters=5000)]
    if len(ends) < 2:
        return min(ids, key=lambda i: energies[i])

    def span(i):
        pos = mol.GetConformer(i).GetPositions()
        return max(np.linalg.norm(pos[a] - pos[b]) for a in ends for b in ends)

    relaxed = [i for i in ids if energies[i] <= min(energies) + 15]
    return max(relaxed, key=span)


def from_smiles(smiles, kind="molecule"):
    """'*' marks where a chain carries on. It becomes a carbon for geometry, then is dropped."""
    mol = Chem.MolFromSmiles(smiles)
    stars = [a.GetIdx() for a in mol.GetAtoms() if a.GetAtomicNum() == 0]
    edit = Chem.RWMol(mol)
    for index in stars:
        atom = edit.GetAtomWithIdx(index)
        atom.SetAtomicNum(6)
        atom.SetNoImplicit(False)
    mol = edit.GetMol()
    Chem.SanitizeMol(mol)
    mol = Chem.AddHs(mol)
    conformer = best_conformer(mol, stars)
    drop, ends = set(), set()
    for index in stars:
        atom = mol.GetAtomWithIdx(index)
        drop.add(index)
        for near in atom.GetNeighbors():
            (drop if near.GetAtomicNum() == 1 else ends).add(near.GetIdx())
    Chem.Kekulize(mol, clearAromaticFlags=True)
    keep = [a.GetIdx() for a in mol.GetAtoms() if a.GetIdx() not in drop]
    new = {old: i for i, old in enumerate(keep)}
    pos = mol.GetConformer(conformer).GetPositions()[keep]
    return pack(
        kind,
        [mol.GetAtomWithIdx(i).GetSymbol() for i in keep],
        principal(pos),
        [
            (new[b.GetBeginAtomIdx()], new[b.GetEndAtomIdx()], int(b.GetBondTypeAsDouble()))
            for b in mol.GetBonds()
            if b.GetBeginAtomIdx() in new and b.GetEndAtomIdx() in new
        ],
        [new[i] for i in ends],
        [mol.GetAtomWithIdx(i).GetFormalCharge() for i in keep],
    )


def ions(main, *others):
    """A set of ions side by side: the main group, then simple ions placed next to its charged atoms."""
    if main:
        data = from_smiles(main, "ions")
    else:
        data = {"k": "ions", "a": [], "b": []}
    points = [np.array(a[1:4]) for a in data["a"]]
    anchors = [i for i, a in enumerate(data["a"]) if len(a) > 4 and a[4] < 0] or list(range(len(points)))
    for n, (el, charge, gap) in enumerate(others):
        if not points:
            spot = np.zeros(3)
        else:
            anchor = points[anchors[n % len(anchors)]]
            best, spot = -1, None
            for theta in np.linspace(0.2, math.pi - 0.2, 12):
                for phi in np.linspace(0, 2 * math.pi, 24, endpoint=False):
                    d = np.array([math.sin(theta) * math.cos(phi), math.sin(theta) * math.sin(phi), math.cos(theta)])
                    trial = anchor + d * gap
                    clear = min(np.linalg.norm(trial - p) for i, p in enumerate(points))
                    room = sorted(np.linalg.norm(trial - p) for p in points)[: 3]
                    score = min(clear, gap - 0.05) * 10 + sum(room) / 3
                    if score > best:
                        best, spot = score, trial
        points.append(spot)
        data["a"].append([el, 0, 0, 0, charge])
    for atom, p in zip(data["a"], principal(points)):
        atom[1:4] = [round(float(v), 2) + 0.0 for v in p]
    return data


def crystal(cell, sites, keep, cutoffs, repeat=(2, 2, 2), order=1, contact=True):
    """cell: 3x3 lattice vectors. sites: (element, charge, fractional xyz). keep: which positions to show."""
    cell = np.array(cell, float)
    found = {}
    for i in range(-repeat[0], repeat[0] + 1):
        for j in range(-repeat[1], repeat[1] + 1):
            for k in range(-repeat[2], repeat[2] + 1):
                for el, charge, frac in sites:
                    p = (np.array(frac, float) + [i, j, k]) @ cell
                    if keep(p):
                        found[tuple(np.round(p, 3) + 0.0)] = (el, charge)
    points = np.array(list(found))
    elements = [v[0] for v in found.values()]
    charges = [v[1] for v in found.values()]
    bonds = link(elements, points, cutoffs, order, contact)
    return pack("crystal", elements, center(points), bonds, charges=charges)


def link(elements, points, cutoffs, order=1, contact=True):
    bonds = []
    for i in range(len(points)):
        for j in range(i + 1, len(points)):
            limit = cutoffs.get(frozenset((elements[i], elements[j])))
            if limit and np.linalg.norm(np.array(points[i]) - points[j]) <= limit[0]:
                covalent = len(limit) > 1
                bonds.append((i, j, limit[1] if covalent else order, *([] if covalent or not contact else [1])))
    return bonds


def cube(a):
    return np.eye(3) * a


def box(*half):
    return lambda p: all(abs(v) <= h + 0.05 for v, h in zip(p, half))


def between(lo, hi):
    return lambda p: all(l - 0.05 <= v <= h + 0.05 for v, l, h in zip(p, lo, hi))


FCC = [(0, 0, 0), (0.5, 0.5, 0), (0.5, 0, 0.5), (0, 0.5, 0.5)]


def rock_salt(a, metal):
    sites = [(metal, 1, f) for f in FCC] + [("Cl", -1, tuple(v + 0.5 if i == 0 else v for i, v in enumerate(f))) for f in FCC]
    return crystal(cube(a), sites, between((0, 0, 0), (a, a, a)), {frozenset((metal, "Cl")): (a / 2 + 0.1,)})


def fcc_metal(a, el):
    return crystal(cube(a), [(el, 0, f) for f in FCC], between((0, 0, 0), (a, a, a)), {frozenset((el,)): (a / math.sqrt(2) + 0.1,)})


def stainless_steel():
    """Austenite: iron's roomier pattern, with two chromium atoms and one nickel among fourteen, close to the real mix."""
    shape = fcc_metal(3.59, "Fe")
    for index, el in ((1, "Cr"), (6, "Cr"), (11, "Ni")):
        shape["a"][index][0] = el
    return shape


def bcc_metal(a, el):
    return crystal(cube(a), [(el, 0, (0, 0, 0)), (el, 0, (0.5, 0.5, 0.5))], between((0, 0, 0), (a * 1.0, a * 1.0, a * 1.0)),
                   {frozenset((el,)): (a * math.sqrt(3) / 2 + 0.1,)})


def hexagonal(a, c):
    return [[a, 0, 0], [-a / 2, a * math.sqrt(3) / 2, 0], [0, 0, c]]


def prune(data, minimum=2, elements=None):
    """Drop atoms on the cut edge that hang by fewer than `minimum` links."""
    while True:
        degree = [0] * len(data["a"])
        for a, b, *_ in data["b"]:
            degree[a] += 1
            degree[b] += 1
        bad = {i for i, d in enumerate(degree) if d < minimum and (not elements or data["a"][i][0] in elements)}
        if not bad:
            points = center([a[1:4] for a in data["a"]])
            for atom, p in zip(data["a"], points):
                atom[1:4] = [round(float(v), 2) + 0.0 for v in p]
            return data
        keep = [i for i in range(len(data["a"])) if i not in bad]
        new = {old: i for i, old in enumerate(keep)}
        data["a"] = [data["a"][i] for i in keep]
        data["b"] = [[new[b[0]], new[b[1]], *b[2:]] for b in data["b"] if b[0] in new and b[1] in new]


def graphene():
    data = crystal(hexagonal(2.46, 10), [("C", 0, (1 / 3, 2 / 3, 0)), ("C", 0, (2 / 3, 1 / 3, 0))],
                   lambda p: math.hypot(p[0], p[1]) < 5.2 and abs(p[2]) < 0.1, {frozenset(("C",)): (1.5, 1)}, (4, 4, 0))
    return double_bonds(prune(data))


def double_bonds(data):
    """One valid way to draw the shared double bonds: a perfect matching over the sheet, as far as it goes."""
    near = {i: [] for i in range(len(data["a"]))}
    for index, (a, b, *_) in enumerate(data["b"]):
        near[a].append((b, index))
        near[b].append((a, index))
    match = {}

    def augment(node, seen):
        for other, index in near[node]:
            if other in seen:
                continue
            seen.add(other)
            if other not in match or augment(match[other][0], seen):
                match[other] = (node, index)
                return True
        return False

    color, stack = {}, [0]
    color[0] = 0
    while stack:
        node = stack.pop()
        for other, _ in near[node]:
            if other not in color:
                color[other] = 1 - color[node]
                stack.append(other)
    for node in near:
        if color.get(node, 0) == 0:
            augment(node, set())
    for _, index in match.values():
        data["b"][index][2] = 2
    return data


def nanotube(n=6, rows=4):
    """An (n,n) armchair tube: a graphene strip rolled up."""
    bond, a = 1.42, 2.46
    radius = 3 * n * bond / (2 * math.pi)
    points = []
    for ring in range(rows):
        for i in range(n):
            for u in ((0, 1) if ring % 2 == 0 else (1.5, 2.5)):
                angle = (3 * i + u) * bond / radius
                points.append((ring * a / 2, radius * math.cos(angle), radius * math.sin(angle)))
    data = pack("crystal", ["C"] * len(points), center(points), link(["C"] * len(points), points, {frozenset(("C",)): (1.55, 1)}))
    return double_bonds(prune(data))


def tetrahedral_network(metal, other, bond, charges):
    """Corner-sharing tetrahedra in the ideal cristobalite pattern."""
    a = bond * 2 * 4 / math.sqrt(3)
    tetra = [(0, 0, 0), (0.5, 0.5, 0), (0.5, 0, 0.5), (0, 0.5, 0.5)]
    tetra += [tuple(v + 0.25 for v in f) for f in tetra]
    middles = []
    for f in tetra[:4]:
        for d in ((1, 1, 1), (1, -1, -1), (-1, 1, -1), (-1, -1, 1)):
            middles.append(tuple(v + s / 8 for v, s in zip(f, d)))
    middle = np.array((0.25, 0.25, 0.25)) * a
    reach = bond * 2 + bond + 0.1
    covalent = charges == (0, 0)
    data = crystal(cube(a), [(metal, charges[0], f) for f in tetra] + [(other, charges[1], f) for f in middles],
                   lambda p: np.linalg.norm(p - middle) < reach, {frozenset((metal, other)): (bond + 0.1, 1) if covalent else (bond + 0.1,)})
    return data


def zinc_oxide():
    a, c, u = 3.25, 5.207, 0.382
    sites = [("Zn", 2, (1 / 3, 2 / 3, 0)), ("Zn", 2, (2 / 3, 1 / 3, 0.5)), ("O", -2, (1 / 3, 2 / 3, u)), ("O", -2, (2 / 3, 1 / 3, 0.5 + u))]
    data = crystal(hexagonal(a, c), sites, lambda p: math.hypot(p[0], p[1]) < 4.0 and -0.7 < p[2] < c + 2.1, {frozenset(("Zn", "O")): (2.15,)})
    return prune(data)


def calcium_chloride():
    a, b, c, x, y = 6.24, 6.43, 4.20, 0.275, 0.325
    sites = [("Ca", 2, (0, 0, 0)), ("Ca", 2, (0.5, 0.5, 0.5))]
    sites += [("Cl", -1, f) for f in ((x, y, 0), (-x, -y, 0), (0.5 + x, 0.5 - y, 0.5), (0.5 - x, 0.5 + y, 0.5))]
    calcium = [(i * a, j * b, k * c) for i in (0, 1) for j in (0, 1) for k in (0, 1)] + [(a / 2, b / 2, c / 2)]
    return crystal(np.diag((a, b, c)), sites, lambda p: min(np.linalg.norm(p - np.array(q)) for q in calcium) < 2.9 and between((-1.8, -2.2, 0), (a + 1.8, b + 2.2, c))(p)
                   , {frozenset(("Ca", "Cl")): (2.9,)})


def iron_chloride():
    """One layer: iron in a honeycomb, six chlorides around each."""
    a, half = 6.065, 1.37
    iron = [("Fe", 3, (1 / 3, 2 / 3, 0)), ("Fe", 3, (2 / 3, 1 / 3, 0))]
    top = [("Cl", -1, (x / 3, y / 3, half / 10)) for x, y in ((1, 0), (0, 1), (2, 2))]
    bottom = [("Cl", -1, (x / 3, y / 3, -half / 10)) for x, y in ((2, 0), (0, 2), (1, 1))]
    data = crystal(hexagonal(a, 10), iron + top + bottom, lambda p: math.hypot(p[0], p[1]) < 6.2, {frozenset(("Fe", "Cl")): (2.6,)}, (3, 3, 0))
    return prune(prune(data, 3, {"Fe"}), 1)


def calcite():
    a, c, x = 4.99, 17.06, 0.257
    shifts = ((0, 0, 0), (2 / 3, 1 / 3, 1 / 3), (1 / 3, 2 / 3, 2 / 3))
    sites = []
    for s in shifts:
        for f in ((0, 0, 0), (0, 0, 0.5)):
            sites.append(("Ca", 2, tuple(np.add(f, s))))
        for z, sign in ((0.25, 1), (0.75, -1)):
            sites.append(("C", 0, tuple(np.add((0, 0, z), s))))
            for f in ((x, 0), (0, x), (-x, -x)):
                sites.append(("O", 0, tuple(np.add((sign * f[0], sign * f[1], z), s))))
    cell = np.array(hexagonal(a, c))
    data = crystal(cell, sites, lambda p: np.linalg.norm(p) < 4.45,
                   {frozenset(("C", "O")): (1.4, 1), frozenset(("Ca", "O")): (2.5,)}, (2, 2, 2))
    # keep only whole carbonate groups and calcium that touches them
    order = {i: [] for i in range(len(data["a"]))}
    for a_, b_, *_ in data["b"]:
        order[a_].append(b_)
        order[b_].append(a_)
    whole = {i for i, at in enumerate(data["a"]) if at[0] == "C" and len(order[i]) == 3}
    oxygen = {j for i in whole for j in order[i]}
    calcium = {i for i, at in enumerate(data["a"]) if at[0] == "Ca" and any(j in oxygen for j in order[i])}
    keep = sorted(whole | oxygen | calcium)
    new = {old: i for i, old in enumerate(keep)}
    atoms = [data["a"][i] for i in keep]
    bonds = [[new[b[0]], new[b[1]], *b[2:]] for b in data["b"] if b[0] in new and b[1] in new]
    seen = set()
    for b in bonds:
        els = (atoms[b[0]][0], atoms[b[1]][0])
        if "C" in els:
            carbon, ox = (b[0], b[1]) if els[0] == "C" else (b[1], b[0])
            if carbon not in seen:
                seen.add(carbon)
                b[2] = 2
            else:
                atoms[ox] = [*atoms[ox][:4], -1]
    data["a"], data["b"] = atoms, bonds
    return prune(data, 1)


def around_metal(metal, charge, count, ligand, bite, distance):
    """Metal held by flat two-oxygen groups. ligand: SMILES whose two oxygens (map numbers 1, 2) face the metal."""
    mol = Chem.MolFromSmiles(ligand)
    stars = [a.GetIdx() for a in mol.GetAtoms() if a.GetAtomicNum() == 0]
    piece = from_smiles(ligand, "piece")
    del mol, stars
    points = np.array([a[1:4] for a in piece["a"]])
    oxygens = [i for i, a in enumerate(piece["a"]) if a[0] == "O"][:2]
    o1, o2 = points[oxygens[0]], points[oxygens[1]]
    middle, across = (o1 + o2) / 2, (o2 - o1) / np.linalg.norm(o2 - o1)
    away = points.mean(axis=0) - middle
    away -= across * (away @ across)
    away /= np.linalg.norm(away)
    third = np.cross(away, across)
    local = (points - middle) @ np.array([away, across, third]).T
    gap = math.sqrt(max(distance ** 2 - (np.linalg.norm(o2 - o1) / 2) ** 2, 0.2))
    local[:, 0] += gap
    elements, charges, all_points, bonds, ends = [metal], [charge], [np.zeros(3)], [], []
    for n in range(count):
        turn = 2 * math.pi * n / count
        tilt = {2: (math.pi / 2) * n, 3: math.radians(55)}[count]
        out = np.array([math.cos(turn), math.sin(turn), 0])
        side = np.array([-math.sin(turn), math.cos(turn), 0])
        up = np.array([0, 0, 1.0])
        axis = side * math.cos(tilt) + up * math.sin(tilt)
        normal = np.cross(out, axis)
        base = len(elements)
        for atom, p in zip(piece["a"], local):
            elements.append(atom[0])
            charges.append(atom[4] if len(atom) > 4 else 0)
            all_points.append(p[0] * out + p[1] * axis + p[2] * normal)
        bonds += [(base + b[0], base + b[1], b[2]) for b in piece["b"]]
        bonds += [(0, base + o, 1, 1) for o in oxygens]
        ends += [base + e for e in piece.get("o", [])]
    return pack("piece", elements, principal(all_points), bonds, ends, charges)


def peptide(*sides):
    """A short piece of protein chain, open at both ends. Each side is the SMILES of one amino acid's side group."""
    parts = []
    for side in sides:
        if side == "PRO":
            parts.append("N1CCC[C@H]1C(=O)")
        elif side == "HYP":
            parts.append("N1C[C@H](O)C[C@H]1C(=O)")
        elif side == "":
            parts.append("NCC(=O)")
        else:
            parts.append(f"N[C@@H]({side})C(=O)")
    return "*" + "".join(parts) + "*"


ALA, SER, CYS, GLN, GLU = "C", "CO", "CS", "CCC(=O)N", "CCC(=O)[O-]"
LYS, ASP, THR, VAL, LEU = "CCCC[NH3+]", "CC(=O)[O-]", "[C@@H](C)O", "C(C)C", "CC(C)C"
MET, DOPA, HIS, PSER = "CCSC", "Cc2ccc(O)c(O)c2", "Cc2c[nH]cn2", "COP(=O)([O-])[O-]"
TRP = "Cc2c[nH]c3ccccc23"

SHAPES = {
    # elements and minerals
    "graphene": graphene,
    "cnt": nanotube,
    "silica": lambda: tetrahedral_network("Si", "O", 1.61, (0, 0)),
    "iron-powder": lambda: bcc_metal(2.87, "Fe"),
    "sulfur": lambda: from_smiles("S1SSSSSSS1"),
    "zno": zinc_oxide,
    "silver-np": lambda: fcc_metal(4.09, "Ag"),
    "gold-np": lambda: fcc_metal(4.08, "Au"),
    "sodium-metal": lambda: bcc_metal(4.29, "Na"),
    # salts
    "cacl2": calcium_chloride,
    "caco3": calcite,
    "fecl3": iron_chloride,
    "zncl2": lambda: tetrahedral_network("Zn", "Cl", 2.27, (2, -1)),
    "cuso4": lambda: ions("[O-]S(=O)(=O)[O-]", ("Cu", 2, 1.97)),
    "nacl": lambda: rock_salt(5.64, "Na"),
    "kcl": lambda: rock_salt(6.29, "K"),
    "sodium-citrate": lambda: ions("OC(CC(=O)[O-])(CC(=O)[O-])C(=O)[O-]", ("Na", 1, 2.4), ("Na", 1, 2.4), ("Na", 1, 2.4)),
    "sodium-hydroxide": lambda: ions("[OH-]", ("Na", 1, 2.3)),
    "sodium-bicarbonate": lambda: ions("OC(=O)[O-]", ("Na", 1, 2.4)),
    "borax": lambda: ions("O[B-]12OB(O)O[B-](O)(OB(O)O1)O2", ("Na", 1, 2.4), ("Na", 1, 2.4)),
    # proteins: a real repeat where there is one, otherwise a typical short piece
    "spider-silk": lambda: from_smiles(peptide(ALA, ALA, ALA, ALA), "chain"),
    "silk-fibroin": lambda: from_smiles(peptide("", ALA, "", SER), "chain"),
    "collagen": lambda: from_smiles(peptide("", "PRO", "HYP"), "chain"),
    "gelatin": lambda: from_smiles(peptide("", "PRO", "HYP"), "chain"),
    "elastin-like": lambda: from_smiles(peptide(VAL, "PRO", "", VAL, ""), "chain"),
    "casein": lambda: from_smiles(peptide(PSER, GLU), "piece"),
    "whey-protein": lambda: from_smiles(peptide(THR, GLN, THR), "piece"),
    "soy-protein": lambda: from_smiles(peptide(GLU, GLN), "piece"),
    "zein": lambda: from_smiles(peptide(LEU, GLN, GLN), "piece"),
    "keratin": lambda: from_smiles("*NC(CSSCC(N*)C(=O)*)C(=O)*", "piece"),
    "mfp5": lambda: from_smiles(peptide(DOPA, LYS, ""), "piece"),
    # enzymes: the working amino acid and its neighbours
    "transglutaminase": lambda: from_smiles(peptide("", CYS, ""), "piece"),
    "tyrosinase": lambda: from_smiles(peptide(HIS), "piece"),
    "laccase": lambda: from_smiles(peptide(HIS, CYS, HIS.replace("2", "3")), "piece"),
    "hrp": lambda: from_smiles(peptide(HIS), "piece"),
    "trypsin": lambda: from_smiles(peptide(ASP, SER, ""), "piece"),
    "papain": lambda: from_smiles(peptide(SER, CYS), "piece"),
    "proteinase-k": lambda: from_smiles(peptide(THR, SER, MET), "piece"),
    # polymers: repeating pieces
    "pva": lambda: from_smiles("*CC(O)CC(O)CC(O)*", "chain"),
    "alginate": lambda: from_smiles("*O[C@H]1[C@H](O)[C@H](O)[C@H](*)O[C@H]1C(=O)[O-]", "chain"),
    "chitosan": lambda: from_smiles("*O[C@H]1[C@H](O)[C@@H](N)[C@H](*)O[C@@H]1CO", "chain"),
    "pu": lambda: from_smiles("*OC(=O)Nc1ccc(C)c(N=C=O)c1", "piece"),
    "latex": lambda: from_smiles("*C/C(C)=C\\CC/C(C)=C\\C*", "chain"),
    "nylon66": lambda: from_smiles("*C(=O)CCCCC(=O)NCCCCCCN*", "chain"),
    "cyanoacrylate": lambda: from_smiles("C=C(C#N)C(=O)OC"),
    "pib": lambda: from_smiles("*CC(C)(C)CC(C)(C)CC(C)(C)*", "chain"),
    "cnf": lambda: from_smiles("*O[C@H]1[C@H](O)[C@@H](O)[C@H](*)O[C@@H]1CO", "chain"),
    "hyaluronic-acid": lambda: from_smiles(
        "*O[C@H]1[C@H](O)[C@@H](O)[C@H](O[C@H]2[C@H](O)[C@@H](CO)O[C@@H](*)[C@@H]2NC(C)=O)O[C@@H]1C(=O)[O-]", "chain"),
    "graphene-oxide": lambda: from_smiles("C12OC1c1cc(O)cc3ccc4cc(C(=O)O)cc2c4c13", "piece"),
    # what built parts are made of
    "build:pla": lambda: from_smiles("*OC(C)C(=O)OC(C)C(=O)*", "chain"),
    "build:petg": lambda: from_smiles("*OCCOC(=O)c1ccc(cc1)C(=O)*", "chain"),
    "build:abs": lambda: from_smiles("*CC(C#N)CC=CCCC(*)c1ccccc1", "chain"),
    "build:pc": lambda: from_smiles("*Oc1ccc(cc1)C(C)(C)c1ccc(cc1)OC(=O)*", "chain"),
    "build:tpu": lambda: from_smiles("*OCCCCOC(=O)Nc1ccc(cc1)Cc1ccc(cc1)NC(=O)*", "chain"),
    "build:acrylic": lambda: from_smiles("*CC(C)(C(=O)OC)CC(C)(*)C(=O)OC", "chain"),
    "build:stainless": stainless_steel,
    # small molecules
    "genipin": lambda: from_smiles("COC(=O)C1=COC(O)C2C1CC=C2CO"),
    "glutaraldehyde": lambda: from_smiles("O=CCCCC=O"),
    "dopamine": lambda: from_smiles("NCCc1ccc(O)c(O)c1"),
    "hydrogen-peroxide": lambda: from_smiles("OO"),
    "glycerol": lambda: from_smiles("OCC(O)CO"),
    "sorbitol": lambda: from_smiles("OC[C@H](O)[C@@H](O)[C@H](O)[C@H](O)CO"),
    "water": lambda: from_smiles("O"),
    "ethanol": lambda: from_smiles("CCO"),
    "methanol": lambda: from_smiles("CO"),
    "acetic-acid": lambda: from_smiles("CC(=O)O"),
    "formic-acid": lambda: from_smiles("C(=O)O"),
    "hfip": lambda: from_smiles("OC(C(F)(F)F)C(F)(F)F"),
    "citric-acid": lambda: from_smiles("OC(CC(=O)O)(CC(=O)O)C(=O)O"),
    # new things a reaction makes
    "new:carbon-dioxide": lambda: from_smiles("O=C=O"),
    "new:hydrogen": lambda: from_smiles("[H][H]"),
    "new:calcium-link": lambda: around_metal("Ca", 2, 2, "*C(=O)[O-]", 0, 2.4),
    "new:copper-link": lambda: around_metal("Cu", 2, 2, "*C(=O)[O-]", 0, 1.95),
    "new:zinc-link": lambda: around_metal("Zn", 2, 2, "*C(=O)[O-]", 0, 2.05),
    "new:iron-link": lambda: around_metal("Fe", 3, 3, "*C(=O)[O-]", 0, 2.05),
    "new:iron-catechol": lambda: around_metal("Fe", 3, 3, "[O-]c1ccc(*)cc1[O-]", 0, 2.02),
    "new:borate-link": lambda: from_smiles("[B-]12(OC(*)CC(*)O1)OC(*)CC(*)O2", "piece"),
    "new:isopeptide": lambda: from_smiles("*CCC(=O)NCCCC*", "piece"),
    "new:quinone": lambda: from_smiles("*C1=CC(=O)C(=O)C=C1", "piece"),
    "new:dityrosine": lambda: from_smiles("Oc1ccc(C*)cc1-c1cc(C*)ccc1O", "piece"),
    "new:imine-bridge": lambda: from_smiles("*N=CCCCC=N*", "piece"),
    "new:cyanoacrylate-chain": lambda: from_smiles("*CC(C#N)(C(=O)OC)CC(C#N)(C(=O)OC)*", "chain"),
    "new:urea-link": lambda: from_smiles("*NC(=O)N*", "piece"),
    "new:sulfur-bridge": lambda: from_smiles("*C=CC(C*)SSC(C*)C=C*", "piece"),
}

# Handedness of the free units (R/S for ring carbons 1 to 5), from their systematic names.
HANDEDNESS = {
    "alginate, alpha-L-guluronate": ("O[C@H:4]1[C@H:3](O)[C@H:2](O)[C@H:1](O)O[C@H:5]1C(=O)O", "RSSSR"),
    "chitosan, beta-D-glucosamine": ("O[C@H:4]1[C@H:3](O)[C@@H:2](N)[C@H:1](O)O[C@@H:5]1CO", "RRRSR"),
    "cellulose, beta-D-glucose": ("O[C@H:4]1[C@H:3](O)[C@@H:2](O)[C@H:1](O)O[C@@H:5]1CO", "RRSSR"),
    "hyaluronate, beta-D-glucuronate": ("O[C@H:4]1[C@H:3](O)[C@@H:2](O)[C@H:1](O)O[C@@H:5]1C(=O)O", "RRSSS"),
}


def check_handedness():
    for name, (smiles, expected) in HANDEDNESS.items():
        mol = Chem.MolFromSmiles(smiles)
        rdCIPLabeler.AssignCIPLabels(mol)
        found = "".join(a.GetProp("_CIPCode") for a in sorted(mol.GetAtoms(), key=lambda a: a.GetAtomMapNum()) if a.GetAtomMapNum())
        assert found == expected, f"{name}: {found}, expected {expected}"


if __name__ == "__main__":
    check_handedness()
    result = {}
    for name, build in SHAPES.items():
        try:
            result[name] = build()
        except Exception as error:  # name the failing shape, then stop
            raise SystemExit(f"{name}: {error!r}")
    lines = [f"  {json.dumps(k)}: {json.dumps(v, separators=(',', ':'))}" for k, v in result.items()]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("{\n" + ",\n".join(lines) + "\n}\n")
    from collections import Counter
    for name, shape in result.items():
        c = Counter(a[0] for a in shape["a"])
        q = sum(a[4] for a in shape["a"] if len(a) > 4)
        print(f"{name:26}{shape['k']:9}{len(shape['a']):4} atoms {len(shape['b']):4} links  q={q:+d} " + " ".join(f"{e}{n}" for e, n in sorted(c.items())))
