"""Builds src/lib/inside/elements.data.json from the open "mendeleev" dataset.

    pip install mendeleev && python scripts/structures/elements.py

Values that were never measured (elements only ever made a few atoms at a time) are left out, not estimated.
"""
import json
import warnings
from pathlib import Path

from mendeleev import get_all_elements

warnings.filterwarnings("ignore")
OUT = Path(__file__).resolve().parents[2] / "src/lib/inside/elements.data.json"
NEVER_IN_BULK = {85, 87, *range(100, 119)}
# Facts the dataset leaves blank or lists for another form.
FIX_STATE = {2: "gas", 6: "solid", 15: "solid", 16: "solid", 34: "solid", 50: "solid"}
FIX_MELT = {15: 44.2, 16: 115.2, 34: 220.8, 50: 231.9}
FIX_BOIL = {15: 280.5, 6: None}
# What the dataset still gives as once guessed, or leaves out: the worked out shells of Ds and Rg, and the +1 of copper and gold.
FIX_SHELLS = {110: "[Rn] 5f14 6d8 7s2", 111: "[Rn] 5f14 6d9 7s2"}
# The dataset lists newer isotopes with half-lives nobody is sure of. These are the ones the weights below stand for.
FIX_MASS = {110: 281, 111: 281, 114: 289, 118: 294}
FIX_CHARGES = {29: [1, 2], 79: [1, 3]}
FAMILY = {
    "Nonmetals": "nonmetal", "Noble gases": "noble", "Alkali metals": "alkali", "Alkaline earth metals": "earth",
    "Metalloids": "metalloid", "Halogens": "halogen", "Poor metals": "poor", "Transition metals": "transition",
    "Lanthanides": "lanthanide", "Actinides": "actinide",
}

SECONDS = {"year": 3.156e7, "day": 86400, "hour": 3600, "minute": 60, "sec": 1, "msec": 1e-3, "usec": 1e-6, "nsec": 1e-9}


def common_mass_number(e):
    """The commonest natural isotope, or the longest-lived one when none is found in nature."""
    if e.atomic_number in FIX_MASS:
        return FIX_MASS[e.atomic_number]
    natural = [i for i in e.isotopes if i.abundance]
    if natural:
        return max(natural, key=lambda i: i.abundance).mass_number
    def life(i):
        unit = i.half_life_unit or ""
        scale = {"kyear": 1e3, "Myear": 1e6, "Gyear": 1e9}.get(unit)
        return (i.half_life or 0) * (scale * SECONDS["year"] if scale else SECONDS.get(unit, 0))
    return max(e.isotopes, key=life).mass_number


rows = []
for e in get_all_elements():
    z, bulk = e.atomic_number, e.atomic_number not in NEVER_IN_BULK
    melt = e.melting_point - 273.15 if e.melting_point else None
    boil = e.boiling_point - 273.15 if e.boiling_point else None
    melt, boil = FIX_MELT.get(z, melt), FIX_BOIL.get(z, boil)
    state = FIX_STATE.get(z) or (None if melt is None else "solid" if melt > 25 else "liquid" if boil is None or boil > 25 else "gas")
    family = {71: "lanthanide", 103: "actinide", 84: "poor"}.get(z) or FAMILY[e.series]
    rows.append({
        "s": e.symbol,
        "f": family if z < 104 else "superheavy",
        "g": e.group_id if e.block != "f" else None,
        "p": e.period,
        "n": common_mass_number(e) - z,
        "e": FIX_SHELLS.get(z) or e.econf,
        # Without a weight measured in nature it is that of the isotope shown.
        "w": common_mass_number(e) if z in {103, 106, 107, 109, 115} else round(e.atomic_weight, 3),
        "r": round(e.covalent_radius_pyykko / 100, 2),
        "en": e.en_pauling,
        "q": [] if z > 103 else FIX_CHARGES.get(z) or e.oxistates,
        "ra": e.is_radioactive or z == 83,
        "c": e.jmol_color,
        **({"st": state, "d": float(f"{e.density:.4g}"), "m": None if melt is None else round(melt, 1), "b": None if boil is None else round(boil, 1)} if bulk else {}),
        **({"l": e.lattice_structure, "a": e.lattice_constant} if bulk and e.lattice_constant and e.lattice_structure else {}),
        **({"cost": e.price_per_kg} if bulk and e.price_per_kg else {}),
    })
assert len(rows) == 118
OUT.write_text("[\n" + ",\n".join("  " + json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
print(len(rows), OUT.stat().st_size)
