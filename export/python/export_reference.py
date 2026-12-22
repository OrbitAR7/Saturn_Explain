"""Reference runs of Janus and Epimetheus for the browser tests.

An independent version of the equations in src/physics/twoMoons.ts, integrated with SciPy's
DOP853 at a relative tolerance of 1e-12. Writes tests/fixtures/two_moons.json.

    python3 export/python/export_reference.py        # about half a minute, three processes
"""

import json
import math
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp

# Cooper et al. (2015), AJ 149, 27, Tables 3, 5 and 6 (km, s)
GM = 3.793120706585872e7
RR = 60330.0
J2, J4, J6 = 1.629084747205768e-2, -9.336977208718450e-4, 9.643662444877887e-5
MJ, ME = 126.51e-3, 35.110e-3
RA, DEC = np.radians([40.59550, 83.53812])
JANUS = ([0.117969400691064e6, 0.925426967020695e5, -0.173829056177225e5],
         [-0.990085822183523e1, 0.124533083800756e2, -0.803656578358153e-1])
EPIMETHEUS = ([0.188797545005757e5, -0.149365181703202e6, 0.103158087510301e5],
              [0.157497527566054e2, 0.174499934532077e1, -0.148701850883106e1])
A_MEAN = 151451.6
DAY = 86400.0


def saturn(x, y, z):
    d2 = x * x + y * y + z * z
    d = math.sqrt(d2)
    s = z / d
    q = RR * RR / d2
    p2, dp2 = (3 * s**2 - 1) / 2, 3 * s
    p4, dp4 = (35 * s**4 - 30 * s**2 + 3) / 8, (140 * s**3 - 60 * s) / 8
    p6, dp6 = (231 * s**6 - 315 * s**4 + 105 * s**2 - 5) / 16, (1386 * s**5 - 1260 * s**3 + 210 * s) / 16
    radial = -GM / d2 * (1 - 3 * J2 * q * p2 - 5 * J4 * q**2 * p4 - 7 * J6 * q**3 * p6)
    along = -GM / d2 * (J2 * q * dp2 + J4 * q**2 * dp4 + J6 * q**3 * dp6)
    # unit vectors: r-hat, and z-hat minus its part along r-hat
    c = (radial - along * s) / d
    return c * x, c * y, c * z + along


def rhs(_t, state):
    x, y, z, u, v, w, X, Y, Z, U, V, W = state.tolist()
    ax, ay, az = saturn(x, y, z)
    bx, by, bz = saturn(X, Y, Z)
    dx, dy, dz = X - x, Y - y, Z - z
    d3 = (dx * dx + dy * dy + dz * dz) ** 1.5
    sx, sy, sz = [-(MJ * p + ME * q) / GM for p, q in ((ax, bx), (ay, by), (az, bz))]
    e, j = ME / d3, MJ / d3
    return np.array([u, v, w, ax + e * dx - sx, ay + e * dy - sy, az + e * dz - sz,
                     U, V, W, bx - j * dx - sx, by - j * dy - sy, bz - j * dz - sz])


def oblate(a):
    q = (RR / a) ** 2
    return 1 + 1.5 * J2 * q - 15 / 8 * J4 * q**2 + 35 / 16 * J6 * q**3


def real_start():
    pole = np.array([math.cos(DEC) * math.cos(RA), math.cos(DEC) * math.sin(RA), math.sin(DEC)])
    node = np.cross([0, 0, 1], pole)
    node /= np.linalg.norm(node)
    turn = np.array([node, np.cross(pole, node), pole])
    return np.concatenate([turn @ np.array(v) for v in (*JANUS, *EPIMETHEUS)])


def round_start(phi_deg, da):
    state = np.zeros(12)
    for o, a, th, m in ((0, A_MEAN + da * ME / (MJ + ME), math.radians(phi_deg), MJ),
                        (6, A_MEAN - da * MJ / (MJ + ME), 0.0, ME)):
        speed = math.sqrt((GM + m) * oblate(a) / a)
        state[o:o + 2] = a * math.cos(th), a * math.sin(th)
        state[o + 3:o + 5] = -speed * math.sin(th), speed * math.cos(th)
    return state


CASES = {
    "real": (real_start(), 1500),
    "tadpole": (round_start(75.0, 0.0), 1500),
    "horseshoe": (round_start(180.0, 70.0), 1500),
}


def run(name):
    y0, days = CASES[name]
    ts = np.arange(0, days + 1, 100) * DAY
    atol = np.tile([1e-6] * 3 + [1e-10] * 3, 2)
    sol = solve_ivp(rhs, (0, ts[-1]), y0, method="DOP853", rtol=1e-12, atol=atol, t_eval=ts)
    return name, {"days": (ts / DAY).tolist(), "states": sol.y.T.tolist()}


if __name__ == "__main__":
    with Pool(3) as pool:
        out = dict(pool.map(run, CASES))
    path = Path(__file__).parents[2] / "tests" / "fixtures" / "two_moons.json"
    path.write_text(json.dumps({"note": "km, km/s; Saturn's equator frame; SciPy DOP853, rtol 1e-12", **out}) + "\n")
    print(path, {k: len(v["days"]) for k, v in out.items()})
