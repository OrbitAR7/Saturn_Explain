# Saturn Explain

[![CI](https://github.com/OrbitAR7/Saturn_Explain/actions/workflows/CI.yml/badge.svg)](https://github.com/OrbitAR7/Saturn_Explain/actions/workflows/CI.yml)

**What keeps an orbit the way it is, and what can change it? A guided 3D tour around Saturn that starts from zero.**

**[Open the live app](https://orbitar7.github.io/Saturn_Explain/)** (runs in the browser, nothing to install)

[![Step 11: a spacecraft around Enceladus with Saturn behind it, and a map of how many days each starting orbit lasts](docs/screenshot.jpg)](https://orbitar7.github.io/Saturn_Explain/)

You need school physics and nothing else. The tour has 18 short steps and one extra. Each one shows a single idea and gives you one thing to try. First you watch a motion, then its map appears beside it, and dragging the dot on the map changes the orbit.

If you already know orbital mechanics, open **Go deeper** in any step. It has the proper terms, the equations, more scenarios, the limits and the sources. A link such as [`?step=trade-map&deeper`](https://orbitar7.github.io/Saturn_Explain/?step=trade-map&deeper) opens it directly.

Inspired by a celestial mechanics course I took at UT Austin.

## The tour

| Steps | What you see | Under Go deeper |
| --- | --- | --- |
| 1–5 | Why nothing falls in, what a sideways push does, where a probe is fast and slow, and the four things that describe an orbit | Conic sections, Kepler's laws, the orbital elements |
| 6–7 | One orbit drawn as a loop, and a map of many orbits | Phase portraits |
| 8–9 | Saturn's bulge turns an orbit, and a map that doesn't notice | J2 precession and the effective potential |
| 10–11 | Saturn stretches a spacecraft's orbit until it hits Enceladus, and a map of how many days each start lasts | Hill's problem with J2 and C22, orbits from 0° to 180° tilt |
| 12–13 | Janus and Epimetheus trade orbits every four years | The averaged Hamiltonian, horseshoes and tadpoles |
| 14–15 | The Sun trades a far moon's tilt for shape, with Kiviuq and Ijiraq as real cases | The Kozai-Lidov effect and its islands above 39.2° |
| 16–17 | Two nearly equal Hyperions drift apart, and order and chaos on one map | Spin-orbit coupling and the surface of section |
| 18 | A short recap | Which orbital elements each cause changes |
| 19 | One more thing: the circle hidden in every orbit's velocity | The hodograph |

When something is drawn larger than it is, the screen says so and by how much.

## Running it

Needs Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the physics tests, `npm run lint` the linter, and `npm run build` makes the static site in `dist/`.

## How it was checked

The orbits, the Enceladus flights and Hyperion's 3D spin are integrated in the browser with an eighth-order Runge-Kutta method (DOP853) written in TypeScript. The rosette comes from its integrals and the Hyperion map from a fixed-step method. Two Python scripts in `export/python/` solve the same problems again with SciPy, written separately and in different coordinates where that was possible. The tests compare the two, then compare both with results that don't come from this code:

- **Hidden circle.** The velocity stays on its circle to 1 part in 10¹⁰.
- **Rosette.** The turn per loop matches SciPy's to 1e-9. With J2, J4 and J6, the orbits of Prometheus and Pandora turn at JPL's rates to within 0.4%.
- **Enceladus.** From a round orbit of radius 300 km tilted by 65°, the spacecraft hits after 2.8 days around a perfectly round Enceladus, and after 2.6 days with its J2 and C22, which is what the app shows. The Jacobi constant holds. An orbit tilted by 30° stays up.
- **Janus and Epimetheus.** The swaps land in January 2006, 2010 and 2014, as Cassini saw. The orbits jump by the published 21 km and 76 km.
- **Kozai-Lidov.** The largest eccentricity follows √(1 − 5/3 cos² i₀) and the islands open at 39.23°. The averaged theory agrees with the full equations to 2%. Kiviuq and Ijiraq stay locked around 90° for 2,000 years, as Ćuk and Burns found.
- **Hyperion.** The chaotic sea runs from below 0.5 to above 2 turns per orbit, facing Saturn steadily turns out to be unstable to tipping over, and the gap between nearby starts grows e-fold in roughly one to three orbits. Wisdom, Peale and Mignard gave about two in 1984.

CI runs the tests, the linter and the build on every push, then deploys `main` to GitHub Pages.

To make the SciPy reference files again:

```bash
pip install -r export/python/requirements.txt
python export/python/export_reference.py
python export/python/export_chapters.py
```

## Limits

- Each step keeps only the forces its idea needs. Steps 1 to 7 and 19 have a point-mass Saturn, steps 8 and 9 add J2, and steps 14 and 15 have a point Saturn and a Sun on a circle. The other moons are left out everywhere, Titan included. The list for each step is at the end of its Go deeper.
- The Enceladus steps use Hill's equations.
- The Hyperion map assumes the spin axis is held upright. The 3D Hyperion is free to tip over, so its dots leave the map's curves. Step 17 starts with the axis held, and a switch lets it go.
- The Hyperion shape and orbit values are the ones from the 1984 paper.
- Nothing here is an ephemeris. Except for the dates of the moon swaps, the positions don't belong to a calendar date.
- Enceladus's surface is a [Cassini map](https://science.nasa.gov/photojournal/color-maps-of-enceladus-2014/) (NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute), shown in grey.
- Saturn, its rings and the other moons are drawn by code. The ring edges, the flattening and the moons' overall shapes are measured. The cloud bands and the other moons' craters are invented.

Sources for every number are linked in each step. Credits are in [ATTRIBUTION.md](ATTRIBUTION.md).

## License

[MIT](LICENSE), except the Enceladus map, which is credited in [ATTRIBUTION.md](ATTRIBUTION.md).
