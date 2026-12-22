# Attribution

## Pictures

Enceladus wears a real map: [Color Maps of Enceladus, 2014 (PIA18435)](https://science.nasa.gov/photojournal/color-maps-of-enceladus-2014/), made from Cassini images.

Credit: NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute.

The original colours are stronger than the eye would see, so `src/assets/enceladus.webp` keeps only light and dark, at 4096 × 2048 pixels. The map is used under the [JPL image use policy](https://www.jpl.nasa.gov/jpl-image-use-policy) and is not covered by this repository's MIT license. NASA and JPL do not endorse this project.

Saturn, its rings, Hyperion, Janus, Epimetheus and the stars are drawn by the code in `src/scene/`.

## Data

| Used for | Source |
| --- | --- |
| Saturn's mass and gravity field, states of Janus and Epimetheus | [Cooper et al. 2015](https://arxiv.org/abs/1406.6492) |
| Swap dates and mean orbit of Janus and Epimetheus | [El Moutamid et al. 2016](https://arxiv.org/abs/1510.00434) |
| Moon orbits and sizes | [JPL Solar System Dynamics](https://ssd.jpl.nasa.gov/sats/) |
| Saturn's orbit around the Sun | [JPL approximate positions of the planets](https://ssd.jpl.nasa.gov/planets/approx_pos.html) |
| Saturn's size, ring edges | [NASA NSSDC fact sheets](https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html) |
| Enceladus's J2 and C22 | [Iess et al. 2014](https://doi.org/10.1126/science.1250551) |
| Kiviuq and Ijiraq locked around 90° | [Ćuk & Burns 2004](https://arxiv.org/abs/astro-ph/0408119) |
| Hyperion's shape and rotation model | [Wisdom, Peale & Mignard 1984](https://web.mit.edu/wisdom/www/hyperion.pdf) |

## Software, fonts and icons

- [three.js](https://threejs.org), MIT
- IBM Plex Sans, SIL Open Font License 1.1, through the `@fontsource` package
- [Lucide](https://lucide.dev) icon paths, ISC
