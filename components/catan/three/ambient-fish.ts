import { Miniature, sides } from "./ambient-model";

// The front fish takes off first. Each row follows a little later on the
// same two swells, leaving a clear stretch of water between the wings.
const school = [
  { x: 25, z: 0, size: 1.12, delay: 0, color: 0xffae22 },
  { x: 2, z: -16, size: .93, delay: .055, color: 0xff782f },
  { x: -3, z: 16, size: 1, delay: .083, color: 0xffd24b },
  { x: -23, z: -10, size: .91, delay: .125, color: 0xffc239 },
  { x: -28, z: 9, size: .81, delay: .16, color: 0xff782f },
];

export function flyingFish(model: Miniature, water: boolean) {
  const amber = 0xed571f, pearl = 0xfff6cd;
  for (const { x, z, size: baseSize, delay, color } of school.slice(0, model.detailed ? 5 : 3)) {
    const size = baseSize * (model.detailed ? 1 : 1.22);
    const body = model.part();
    body.scale.setScalar(size);
    body.oval(color, [1, 0, 0], [7.6, 3.52, 2.98]);
    body.oval(pearl, [1.73, -1.32, 0], [6.45, 2.49, 2.55]);
    body.fabric(amber, [[-3.8, 2.1], [-3.4, 5.38], [1.72, 2.92]]);
    const tail = model.part(body, [-5.4, 0, 0]);
    tail.taper(color, [1.2, 0, 0], [-2, 0, 0], 2.03, .86);
    tail.fabric(amber, [[-.5, 0], [-5.5, 4.12], [-4.3, 0], [-5.5, -4.12]]);
    const fins: { side: number; fin: typeof body }[] = [];
    for (const side of sides) {
      body.oval(0x23233c, [5.26, .95, side * 2.21], [.96, 1, .52]);
      body.oval(0xffffff, [5.47, 1.33, side * 2.63], [.29, .3, .15]);
      if (model.detailed) {
        const fin = model.part(body, [2.4, -.1, side * 2.16]);
        fin.oval(pearl, [-3.16, 0, side * 3.4], [5.62, .36, 1.7], 0, 0, side * .81);
        fin.taper(0xff9330, [0, 0, 0], [-5.6, 0, side * 7.42], .62, .1);
        fins.push({ side, fin });
      } else {
        body.oval(pearl, [-.88, 0, side * 4.28], [4.67, .5, 1.63], 0, 0, side * .71);
      }
    }

    const splash = water ? model.part() : null;
    if (splash) {
      splash.castShadow = false;
      const count = model.detailed ? 10 : 6;
      for (let i = 0; i < count; ++i) {
        const angle = 2 * Math.PI * i / count;
        const dx = Math.sin(angle), dz = Math.cos(angle);
        splash.oval(0xe4ffff, [dx * 5, 0, dz * 5], [12 / count, .63, .51], 0, 0, angle);
        splash.oval(0xbeefff, [dx * 3.88, 2.5 + 2 * Math.cos(i * 2.16), dz * 3.88], [.54, 1.06, .54]);
      }
    }
    model.motions.push((t, p) => {
      const progress = p - delay;
      const phase = (progress - (progress < .4 ? .095 : .53)) / .205;
      const lift = Math.max(0, 4 * phase * (1 - phase));
      const beat = t * 9.2 + 28 * delay;
      const dive = Math.max(0, 1 - p / .09, 1 - (1 - p) / .09);
      const pitch = Math.max(-1, Math.min(1, 1 - 2 * phase));
      const jumping = Math.max(0, Math.min(1, 1 + phase * 6, 1 + (1 - phase) * 6));
      body.position.set(x + 1.5 * Math.sin(beat * .26), -.9 + 18 * size * lift + .7 * Math.sin(beat * .57) - 10 * dive, z + Math.sin(beat * .35) * 2);
      body.rotation.z = .08 * Math.cos(beat * .57) + jumping * Math.atan(pitch * 1.46);
      body.rotation.y = .12 * Math.cos(beat);
      body.rotation.x = lift * .45 * Math.sin(beat * .32);
      tail.rotation.y = (.6 - .42 * lift) * Math.sin(beat);
      for (const { fin, side } of fins) {
        fin.rotation.y = side * (-.68 + lift * .67);
        fin.rotation.x = side * (.32 - lift * (.5 + .21 * Math.sin(t * 19)));
      }
      if (!splash) return;
      const launch = phase < .5;
      const age = (phase - (launch ? -.025 : .89)) / .34;
      splash.visible = age > 0 && age < 1;
      if (!splash.visible) return;
      const spread = size * (.35 + age);
      splash.position.set(x + (launch ? 1 : 6) - 12 * age, .35 - age * age, body.position.z);
      splash.scale.set(spread, Math.sin(Math.PI * age) * (launch ? .86 : 1.52), spread);
    });
  }
}
