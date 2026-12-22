"""Reference runs for the chapters other than Janus and Epimetheus.

Each problem is written here a second time, in plain km and seconds or in different variables
from the TypeScript, and integrated with SciPy's DOP853 at a relative tolerance near 1e-13.
Writes tests/fixtures/chapters.json.

    python3 export/python/export_chapters.py        # a few seconds, four processes
"""

import json
import math
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from scipy.integrate import quad, solve_ivp
from scipy.optimize import brentq

GM = 3.793120706585872e7
RR = 60330.0
J2 = 1.629084747205768e-2
DAY = 86400.0
AU = 149597870.7
TIGHT = dict(method="DOP853", rtol=1e-13)


def two_body():
    """An ellipse from 3 to 12 Saturn radii, in Cartesian coordinates."""
    rp, ra = 3 * 60268.0, 12 * 60268.0
    v = math.sqrt(2 * GM * ra / (rp * (rp + ra)))
    ts = np.linspace(0, 10 * DAY, 41)
    f = lambda _t, s: [s[2], s[3], -GM * s[0] / math.hypot(s[0], s[1]) ** 3, -GM * s[1] / math.hypot(s[0], s[1]) ** 3]
    sol = solve_ivp(f, (0, ts[-1]), [rp, 0, 0, v], atol=[1e-6, 1e-6, 1e-11, 1e-11], t_eval=ts, **TIGHT)
    return {"t": ts.tolist(), "states": sol.y.T.tolist()}


def rosette():
    """An equatorial orbit under J2 in Cartesian coordinates, and its turn per loop by quadrature."""
    out = []
    for rp, ra, mult in ((2.35, 5.0, 1), (2.35, 5.0, 20), (1.2, 3.0, 1)):
        j = J2 * mult
        rp, ra = rp * RR, ra * RR
        g = lambda r: GM / r + GM * j * RR**2 / (2 * r**3)
        h = math.sqrt(2 * (g(rp) - g(ra)) / (1 / rp**2 - 1 / ra**2))
        energy = h * h / (2 * rp * rp) - g(rp)

        def f(_t, s):
            r = math.hypot(s[0], s[1])
            k = -GM / r**3 * (1 + 1.5 * j * (RR / r) ** 2)
            return [s[2], s[3], k * s[0], k * s[1]]

        ts = np.linspace(0, 40 * DAY, 41)
        sol = solve_ivp(f, (0, ts[-1]), [rp, 0, 0, h / rp], atol=[1e-6, 1e-6, 1e-11, 1e-11], t_eval=ts, **TIGHT)

        # r = mean + half-width * sin(u) takes the square-root ends out of the integral
        def turn(u):
            r = (rp + ra) / 2 + (ra - rp) / 2 * math.sin(u)
            q = 2 * (energy + g(r)) - h * h / r**2
            return h / r**2 * (ra - rp) / 2 * math.cos(u) / math.sqrt(q)

        angle = 2 * quad(turn, -math.pi / 2, math.pi / 2, epsabs=1e-13, epsrel=1e-13, limit=400)[0]
        out.append({"rp": rp, "ra": ra, "mult": mult, "h": h, "turn": angle, "t": ts.tolist(), "states": sol.y.T.tolist()})
    return out


# Enceladus: JPL GM, radius and period; Iess et al. (2014) J2 and C22
E_GM, E_R, E_N = 7.21037, 252.1, 2 * math.pi / (1.370218 * DAY)


def enceladus(case):
    a, tilt, ex, ey, j2, c22 = case
    e, w = math.hypot(ex, ey), math.atan2(ey, ex)
    inc = math.acos(math.cos(math.radians(tilt)) / math.sqrt(1 - e * e))
    # at the node: radius, radial and transverse speed from the conic, true anomaly -w
    p = a * (1 - e * e)
    r = p / (1 + e * math.cos(w))
    k = math.sqrt(E_GM / p)
    vr, vt = k * e * math.sin(-w), k * (1 + e * math.cos(w))
    start = [r, 0, 0, vr, vt * math.cos(inc) - E_N * r, vt * math.sin(inc)]

    def potential_gradient(x, y, z):
        r2 = x * x + y * y + z * z
        r = math.sqrt(r2)
        lat, xy = z * z / r2, (x * x - y * y) / r2
        q = (E_R / r) ** 2
        # U = GM/r (1 - J2 q P2 + 3 C22 q xy); split into radial and Cartesian parts
        radial = -E_GM / r2 * (1 - 3 * q * j2 * (1.5 * lat - 0.5) + 9 * c22 * q * xy)
        fx = E_GM / r * q * (3 * j2 * lat * x / r2 + 3 * c22 * (2 * x / r2 - 2 * xy * x / r2))
        fy = E_GM / r * q * (3 * j2 * lat * y / r2 + 3 * c22 * (-2 * y / r2 - 2 * xy * y / r2))
        fz = E_GM / r * q * (-3 * j2 * (z / r2 - lat * z / r2) + 3 * c22 * (-2 * xy * z / r2))
        return radial * x / r + fx, radial * y / r + fy, radial * z / r + fz

    def f(_t, s):
        x, y, z, u, v, w_ = s
        gx, gy, gz = potential_gradient(x, y, z)
        return [u, v, w_, gx + 2 * E_N * v + 3 * E_N**2 * x, gy - 2 * E_N * u, gz - E_N**2 * z]

    hit = lambda _t, s: math.sqrt(s[0] ** 2 + s[1] ** 2 + s[2] ** 2) - E_R
    hit.terminal, hit.direction = True, -1
    sol = solve_ivp(f, (0, 6 * DAY), start, atol=[1e-9] * 3 + [1e-13] * 3, events=hit, dense_output=True, **TIGHT)
    ts = np.linspace(0, sol.t[-1] * 0.98, 21)
    return {"a": a, "tilt": tilt, "x": ex, "y": ey, "j2": j2, "c22": c22, "t": ts.tolist(),
            "states": sol.sol(ts).T.tolist(), "impact": sol.t[-1] / DAY if len(sol.t_events[0]) else None}


def kiviuq(_):
    """Kiviuq from JPL's mean elements with the Sun on a circle, km and seconds, plain third-body form."""
    g = math.radians
    ci = lambda x: math.cos(g(x))
    si = lambda x: math.sin(g(x))

    def rot(i, w, node):
        rz = lambda t: np.array([[ci(t), -si(t), 0], [si(t), ci(t), 0], [0, 0, 1]])
        rx = np.array([[1, 0, 0], [0, ci(i), -si(i)], [0, si(i), ci(i)]])
        return rz(node) @ rx @ rz(w)

    a, e, m = 11307400.0, 0.275, g(183.2)
    ea = brentq(lambda x: x - e * math.sin(x) - m, 0, 2 * math.pi, xtol=1e-15)
    n = math.sqrt(GM / a**3)
    b = math.sqrt(1 - e * e)
    pos = np.array([a * (math.cos(ea) - e), a * b * math.sin(ea), 0])
    vel = np.array([-math.sin(ea), b * math.cos(ea), 0]) * a * n / (1 - e * math.cos(ea))
    to_orbit = rot(2.48599187, 0, 113.66242448).T @ rot(48.0, 91.8, 352.7)
    sun_a, gs = 9.53667594 * AU, 1.32712440041279419e11
    ns = math.sqrt((gs + GM) / sun_a**3)

    # Saturn's true longitude at J2000 (JPL table 1); the Sun is on the other side
    peri, long, ecc = g(92.59887831), g(49.95424423), 0.05386179
    es = brentq(lambda x: x - ecc * math.sin(x) - (long - peri), -math.pi, math.pi, xtol=1e-15)
    true = 2 * math.atan(math.sqrt((1 + ecc) / (1 - ecc)) * math.tan(es / 2))
    phase = true + peri - g(113.66242448) + math.pi

    def f(t, s):
        r = s[:3]
        d = np.array([sun_a * math.cos(phase + ns * t), sun_a * math.sin(phase + ns * t), 0])
        acc = -GM * r / np.linalg.norm(r) ** 3 + gs * ((d - r) / np.linalg.norm(d - r) ** 3 - d / sun_a**3)
        return np.concatenate([s[3:], acc])

    ts = np.linspace(0, 60 * 365.25 * DAY, 13)
    sol = solve_ivp(f, (0, ts[-1]), np.concatenate([to_orbit @ pos, to_orbit @ vel]), atol=[1e-4] * 3 + [1e-10] * 3, t_eval=ts, **TIGHT)
    return {"t": ts.tolist(), "states": sol.y.T.tolist()}


# Hyperion: Wisdom, Peale & Mignard (1984)
ECC, A, B, C = 0.1, 0.5956, 0.8595, 1.0


def hyperion(case):
    """Rotation in Cartesian orbit coordinates and a rotation matrix, so no anomaly or quaternion."""
    th, p, tilt, orbits = case
    c, s = math.cos(th), math.sin(th)
    ct, st = math.cos(tilt), math.sin(tilt)
    body = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1.0]]) @ np.array([[1, 0, 0], [0, ct, -st], [0, st, ct]])
    start = np.concatenate([[1 - ECC, 0, 0, math.sqrt((1 + ECC) / (1 - ECC))], body.ravel(), [0, 0, p]])
    inertia = np.array([A, B, C])

    def f(_t, y):
        r = math.hypot(y[0], y[1])
        m = y[4:13].reshape(3, 3)
        w = y[13:]
        u = m.T @ np.array([y[0], y[1], 0]) / r
        torque = 3 / r**3 * np.cross(u, inertia * u)
        cross = np.array([[0, -w[2], w[1]], [w[2], 0, -w[0]], [-w[1], w[0], 0]])
        return np.concatenate([[y[2], y[3], -y[0] / r**3, -y[1] / r**3], (m @ cross).ravel(), (torque - np.cross(w, inertia * w)) / inertia])

    ts = np.arange(orbits + 1) * 2 * math.pi
    sol = solve_ivp(f, (0, ts[-1]), start, atol=1e-13, t_eval=ts, **TIGHT)
    return {"th": th, "p": p, "tilt": tilt, "matrix": sol.y[4:13].T.tolist(), "spin": sol.y[13:].T.tolist()}


CASES = [
    ("two_body", two_body, None), ("rosette", rosette, None), ("kiviuq", kiviuq, 0),
    ("enceladus_round_field", enceladus, (300, 65, 0, 0, 0, 0)),
    ("enceladus_real_field", enceladus, (300, 65, 0, 0, 5435.2e-6, 1549.8e-6)),
    ("enceladus_oval", enceladus, (330, 80, 0.05, -0.12, 5435.2e-6, 1549.8e-6)),
    ("enceladus_low", enceladus, (300, 30, 0.03, 0.02, 5435.2e-6, 1549.8e-6)),
    ("hyperion_calm", hyperion, (0.2, 2.7, 0.0, 20)),
    ("hyperion_chaotic", hyperion, (1.4, 1.0, 0.0, 6)),
    ("hyperion_free", hyperion, (math.pi / 2, 1.0, 0.1, 5)),
]


def run(case):
    name, fn, arg = case
    return name, fn() if arg is None else fn(arg)


if __name__ == "__main__":
    with Pool(4) as pool:
        out = dict(pool.map(run, CASES, chunksize=1))
    path = Path(__file__).parents[2] / "tests" / "fixtures" / "chapters.json"
    path.write_text(json.dumps({"note": "SciPy DOP853, rtol 1e-13; km and s unless the script says otherwise", **out}) + "\n")
    print(path, {k: v.get("impact") for k, v in out.items() if k.startswith("enceladus")})
