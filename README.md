# Saturn Explain

[![CI](https://github.com/OrbitAR7/Saturn_Explain/actions/workflows/CI.yml/badge.svg)](https://github.com/OrbitAR7/Saturn_Explain/actions/workflows/CI.yml)

**Six ideas from orbital mechanics around Saturn, each shown as a 3D orbit next to the map that governs it.**

**[Open the live app](https://orbitar7.github.io/Saturn_Explain/)** (runs in the browser, nothing to install)

[![Chapter 3: a spacecraft around Enceladus with Saturn behind it, and a map of how many days each starting orbit lasts](docs/screenshot.jpg)](https://orbitar7.github.io/Saturn_Explain/)

A phase portrait is hard to read until you can see the motion it stands for. Here the two sit side by side. Drag the point on the map and the orbit changes under your finger. Let the orbit run and it moves the point.

Inspired by a celestial mechanics course I took at UT Austin.

## Chapters

| # | Chapter | The motion | The map |
| --- | --- | --- | --- |
| 1 | The hidden circle | A probe on an ellipse around Saturn | Its velocity, which always traces a perfect circle |
| 2 | The rosette | The same probe once Saturn is flattened: the ellipse turns a little on every loop | Distance against radial speed, with the effective potential below. This path closes even though the orbit doesn't |
| 3 | Enceladus lets nothing stay | A spacecraft 48 km above Enceladus, pulled by Saturn until it hits the ice | Every starting shape, coloured by how many days it lasts |
| 4 | Two moons that trade places | Janus and Epimetheus swapping orbits every four years | The averaged Hamiltonian of the pair, with its horseshoes and tadpoles |
| 5 | Tilt for shape | A far moon trading tilt for eccentricity under the Sun's pull (Kozai-Lidov), with Kiviuq and Ijiraq as real cases | The shape of the orbit, with the two islands that open above 39.2° |
| 6 | The moon that tumbles | Hyperion's chaotic rotation in three dimensions, starting with its spin axis tipped by 45° | Its spin once per orbit. Click anywhere to start it there |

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

- Each chapter keeps only the forces its idea needs. Chapter 1 has a point-mass Saturn, chapter 2 adds J2, and chapter 5 has a point Saturn and a Sun on a circle. The other moons are left out everywhere, Titan included. The list for each chapter is in the app, under its sources.
- Chapter 3 uses Hill's equations. Real mission studies add more of the gravity field, the moon's eccentricity and engine burns.
- Chapter 6's map assumes the spin axis is held upright. The 3D Hyperion is free to tip over, so its dots leave the map's curves. A switch holds it upright for comparison.
- The Hyperion shape and orbit values are the ones from the 1984 paper.
- Nothing here is an ephemeris. Except for the swap dates in chapter 4, the positions don't belong to a calendar date.
- Enceladus's surface is a [Cassini map](https://science.nasa.gov/photojournal/color-maps-of-enceladus-2014/) (NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute), shown in grey. Its small shadows come from the original photos, so they don't follow the Sun in the scene.
- Saturn, its rings and the other moons are drawn by code. The ring edges, the flattening and the moons' overall shapes are measured. The cloud bands and the other moons' craters are invented.

Sources for every number are linked in each chapter. Credits are in [ATTRIBUTION.md](ATTRIBUTION.md).

## License

[MIT](LICENSE), except the Enceladus map, which is credited in [ATTRIBUTION.md](ATTRIBUTION.md).
