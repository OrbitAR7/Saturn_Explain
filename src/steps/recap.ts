import { Falling } from './falling';
import { para, table } from './step';

const to = (id: string, text: string) => `<a href="?step=${id}">${text}</a>`;

/** The first scene again, with the answer to the tour's question. */
class Recap extends Falling {
  override id = 'recap';
  override title = 'So, what keeps an orbit?';
  override body = [
    'An orbit is falling, with enough sideways speed to keep missing. If a perfectly round Saturn were alone, its size, shape, tilt and direction would stay the same for ever.',
    `<table class="plain">
      <thead><tr><th>What pulls</th><th>What changes</th></tr></thead>
      <tbody>
        <tr><td>Saturn’s bulge</td><td>${to('bulge', 'direction')}</td></tr>
        <tr><td>A heavy neighbour</td><td>${to('stretch', 'shape')}</td></tr>
        <tr><td>A moon on almost the same orbit</td><td>${to('swap', 'size')}</td></tr>
        <tr><td>The Sun, far out</td><td>${to('trade', 'tilt and shape')}</td></tr>
        <tr><td>Saturn, on a lopsided moon</td><td>${to('tumble', 'its spin')}</td></tr>
      </tbody>
    </table>`,
    'The first four follow patterns that fit on a map. The last can be chaos.',
  ];
  override action = '<b>Pick an underlined word</b> to see it again, or open “Go deeper” in any step for the equations, more controls and the sources.';
  override lead = 'The tour ends here. One surprise is left, if you like.';

  protected override more(): HTMLElement[] {
    return [
      para('In the language of celestial mechanics, two-body motion keeps every orbital element except the place along the orbit, and each perturbation acts on its own set of them:'),
      table(
        ['Cause', 'Name', 'What changes', 'What stays'],
        [
          ['Saturn’s bulge', 'J2 precession', 'ω (and the node, if tilted)', 'a, e, i on average'],
          ['Saturn, seen from Enceladus', 'Tidal perturbation in Hill’s problem', 'e, ω, i', 'a on average'],
          ['A co-orbital moon', '1:1 resonance', 'a, and the angle between the moons', 'the averaged energy'],
          ['The Sun', 'Kozai-Lidov effect', 'e, i, ω, node', 'a, (1 − e²) cos² i'],
          ['Torque on Hyperion', 'Spin-orbit coupling', 'the spin', 'the orbit'],
        ],
      ),
      ...super.more(),
    ];
  }
}

export const recapStep = () => new Recap();
