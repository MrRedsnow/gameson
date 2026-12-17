// Standalone WebGL regression check. Run with node tests/catan-night-lights-browser.mjs.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { resolve } from "node:path";

const bundle = await build({
  stdin: {
    contents: `
      import * as THREE from "three";
      import { makeNightLighting } from "./components/catan/three/night-lights";
      window.nightTest = { THREE, makeNightLighting };
    `,
    resolveDir: resolve(import.meta.dirname, ".."),
  },
  bundle: true, platform: "browser", write: false,
});

function measure(detailed) {
  const { THREE, makeNightLighting } = window.nightTest;
  const renderer = new THREE.WebGLRenderer({ antialias: detailed });
  renderer.setSize(512, 512);
  renderer.shadowMap.enabled = detailed;
  renderer.shadowMap.autoUpdate = false;
  const gl = renderer.getContext();
  const world = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-64, 64, 64, -64, .1, 150);
  camera.position.set(0, 80, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(128, 128).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0xbcbcbc }));
  const wall = new THREE.Mesh(new THREE.BoxGeometry(3, 10, 1), new THREE.MeshStandardMaterial());
  const roof = new THREE.Mesh(new THREE.BoxGeometry(14, 1, 7), new THREE.MeshStandardMaterial());
  roof.position.set(0, 14, 0);
  floor.receiveShadow = wall.castShadow = roof.castShadow = true;
  wall.visible = roof.visible = false;
  world.add(floor, wall, roof, new THREE.AmbientLight(0xffffff, .08));
  const vertices = [[-64, -64], [64, -64], [64, 64], [-64, 64]].map(([x, y]) => ({ x, y }));
  const lighting = makeNightLighting({ vertices }, detailed);

  // The overhead camera sees each probe unobstructed. A blocker halfway
  // from the lamp to a probe can only darken that probe by casting a shadow.
  const pixels = new Uint8Array(4 * 4 * 4);
  function sample(x, z, channel = 0) {
    gl.readPixels(256 + x * 4 - 2, 256 - z * 4 - 2, 4, 4, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let total = 0;
    for (let i = channel; i < pixels.length; i += 4) total += pixels[i];
    return total / 16;
  }
  function render() {
    world.updateMatrixWorld(true);
    lighting.render(renderer, world);
    renderer.render(world, camera);
  }
  function frame() {
    render();
    return [sample(-4, 20), sample(4, 20)];
  }
  function windowFrame() {
    render();
    return { front: sample(0, 12), back: sample(0, -12), side: sample(12, 0) };
  }
  try {
    const dark = frame();
    lighting.setLights([{ kind: "house", point: [0, 8, 0] }]);
    const lit = frame();
    wall.visible = true;
    wall.position.set(-2, 5, 10);
    const left = frame();
    wall.position.x = 2;
    const right = frame();
    lighting.setLights([]);
    const off = frame();

    // The window sits underneath the eaves. Its light passes under the roof
    // but cannot pass through a wall between the window and the front probe.
    wall.visible = false;
    roof.visible = true;
    const baseline = windowFrame();
    lighting.setLights([{ kind: "window", point: [0, 8, 0], direction: [0, 1] }]);
    const forward = windowFrame();
    const blue = sample(0, 12, 2);
    wall.position.set(0, 5, 6);
    wall.visible = true;
    const shadow = windowFrame();
    wall.visible = false;
    roof.rotation.y = Math.PI / 2;
    lighting.setLights([{ kind: "window", point: [0, 8, 0], direction: [1, 0] }]);
    const rotated = windowFrame();
    lighting.setLights([]);
    const unlit = windowFrame();
    const windowLight = { baseline, forward, blue, shadow, rotated, unlit };

    roof.visible = false;
    render();
    const ambient = sample(0, 15);
    lighting.setLights([{ kind: "token", point: [0, 0, 0] }]);
    render();
    const token = {
      ambient, near: sample(0, 15), opposite: sample(0, -15),
      mid: sample(0, 32), edge: sample(0, 46), outside: sample(0, 55),
    };
    lighting.setLights([]);
    render();
    token.off = sample(0, 15);
    return { dark, lit, left, right, off, windowLight, token, error: gl.getError() };
  } finally {
    lighting.dispose();
    for (const mesh of [floor, wall, roof]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    renderer.dispose();
  }
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", event => { if (event.type() === "error") errors.push(event.text()); });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const detailed of [false, true]) {
    const result = await page.evaluate(measure, detailed);
    const { dark, lit, left, right, off } = result;
    console.log(detailed ? "3D detailliert" : "3D einfach", result);
    assert.deepEqual(errors, []);
    assert.equal(result.error, 0);
    for (const i of [0, 1]) {
      const gain = lit[i] - dark[i];
      assert.ok(gain > 10, "The lantern must visibly illuminate both ground samples");
      assert.ok([left, right][i][i] < dark[i] + gain * .45, "The wall must block the lantern");
      assert.ok([right, left][i][i] > dark[i] + gain * .8, "The opposite sample must remain lit");
      assert.ok(Math.abs(off[i] - dark[i]) < 2, "Switching off the light must clear its contribution");
    }
    const { baseline, forward, blue, shadow, rotated, unlit } = result.windowLight;
    const gain = forward.front - baseline.front;
    assert.ok(gain > 10, "Window light must reach the ground under a projecting roof");
    assert.ok(forward.front > blue + 5, "Window light must be warm");
    assert.ok(forward.back < baseline.back + 2, "Window light must not shine backwards");
    assert.ok(forward.side < baseline.side + 2, "Window light must not shine perpendicular to its normal");
    assert.ok(shadow.front < baseline.front + gain * .45, "A wall must block the window light");
    assert.ok(rotated.side > baseline.side + 10, "Window light must follow the rotated normal");
    assert.ok(rotated.front < baseline.front + 2, "The old direction must go dark after rotation");
    for (const probe of Object.keys(baseline)) {
      assert.ok(Math.abs(unlit[probe] - baseline[probe]) < 2, "Switching off a window must clear its glow");
    }
    const { near, opposite, mid, edge, outside, ambient } = result.token;
    // The previous glow measured 93 and 62 against an ambient red channel of 30.
    // Compare gains so a brighter background alone cannot satisfy these checks.
    assert.ok(near - ambient > 63 + 5, "Token light must be brighter at 15 units");
    assert.ok(mid - ambient > 32 + 5, "Token light must be brighter at 32 units");
    assert.ok(Math.abs(near - opposite) <= 3, "Token light must spread equally to both sides");
    assert.ok(near > mid && mid > edge, "Token light must fade with distance");
    assert.ok(edge > ambient + 5, "Token light must still be visible at 46 units");
    assert.ok(Math.abs(outside - ambient) < 2, "Token light must fade out by 55 units");
    assert.ok(Math.abs(result.token.off - ambient) < 2, "Switching off a token must clear its glow");
  }
} finally {
  await browser.close();
}
