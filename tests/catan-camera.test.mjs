import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

// Exercise the same controller used by the board with real pointer sequences.
const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-camera-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  entryPoints: ["lib/catan-camera.ts"], absWorkingDir: root,
  bundle: true, platform: "node", format: "cjs", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const {
  fitCamera, cameraMetrics, constrainCamera, panCamera, zoomCamera, transformCamera,
  BoardCameraFrameScheduler, BoardGestureController, MIN_BOARD_ZOOM, MAX_BOARD_ZOOM,
  islandOverviewFit, islandProjection, islandPoint, transformIslandCamera,
} = createRequire(import.meta.url)(output);
const bounds = { x: -400, y: -300, width: 800, height: 600 };
const size = { width: 400, height: 300 };
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-8, `${message ?? "Wert"}: ${actual} statt ${expected}`);
const worldAt = (camera, point, viewport = size, board = bounds) => {
  const { scale } = cameraMetrics(board, viewport, camera);
  return { x: camera.x + (point.x - viewport.width / 2) / scale, y: camera.y + (point.y - viewport.height / 2) / scale };
};
const samePoint = (actual, expected) => { near(actual.x, expected.x, "x"); near(actual.y, expected.y, "y"); };
const controller = () => new BoardGestureController(bounds, size);
const down = (gesture, id, x, y) => gesture.pointerDown({ id, x, y });
const move = (gesture, id, x, y) => gesture.pointerMove({ id, x, y });
const tap = (gesture, duration = 60) => {
  gesture.pointerDown({ id: 1, x: 236, y: 145 }, true, 0);
  gesture.pointerUp(1, duration);
};

test("3D keeps outlying hulls and masts in the overview without shifting the 2D frame", () => {
  const center = fitCamera(bounds);
  const boats = [{ x: -380, y: 80 }, { x: 70, y: -305 }];
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const islandFit = islandOverviewFit(bounds, viewport, boats);
    const screen = { ...viewport, islandFit };
    const frame = cameraMetrics(bounds, screen, center);
    assert.deepEqual(frame, cameraMetrics(bounds, viewport, center));
    const { a, d, fit } = islandProjection(center, bounds, screen);
    assert.ok(fit < islandOverviewFit(bounds, viewport));
    for (const { x, y } of boats) {
      assert.ok(Math.abs(a * x) + fit * 24 < frame.width / 2);
      assert.ok(Math.abs(d * y - fit * 28) < frame.height / 2);
    }
  }
});

test("3D blickt beim Zoomen tiefer und schwenkt auch am Rand nur leicht zur Inselmitte", () => {
  const degrees = value => value * 180 / Math.PI;
  for (const zoom of [.55, 1, 3, 6]) {
    const center = { ...fitCamera(bounds), zoom };
    const angle = zoom <= 1 ? 48 : 40;
    const projection = islandProjection(center, bounds, size);
    near(projection.yaw, 0);
    near(degrees(projection.elevation), angle);
    for (const x of [-800, 0, 800]) for (const y of [-600, 0, 600]) {
      const { yaw, elevation } = islandProjection(constrainCamera({ x, y, zoom }, bounds, size), bounds, size);
      assert.equal(Math.sign(yaw), Math.sign(x));
      assert.ok(Math.abs(degrees(yaw)) <= 5.50001);
      assert.ok(Math.abs(degrees(elevation) - angle) <= 2.00001);
      if (zoom >= 3 && !y) near(degrees(yaw), Math.sign(x) * 5.5);
      if (y) assert.equal(Math.sign(angle - degrees(elevation)), Math.sign(y));
    }
  }
});

test("In 3D bleiben Mauszeiger und bewegter Pinch-Mittelpunkt auf demselben Punkt am Boden", () => {
  for (const size of [{width:390,height:844}, {width:844,height:390}, {width:1440,height:1000}]) {
    const from = { x: size.width * .58, y: size.height * .44 };
    const to = { x: size.width * .48, y: size.height * .53 };
    const camera = { x: 74, y: -35, zoom: 1.4 };
    const anchor = islandPoint(camera, bounds, size, from);
    for (const destination of [from, to]) {
      const next = transformIslandCamera(camera, bounds, size, 2.3, from, destination);
      const { a,b,c,d } = islandProjection(next, bounds, size);
      const { scale } = cameraMetrics(bounds, size, next);
      const x = anchor.x - next.x, y = anchor.y - next.y;
      assert.ok(Math.abs((a*x+c*y)*scale + size.width/2 - destination.x) < .01);
      assert.ok(Math.abs((b*x+d*y)*scale + size.height/2 - destination.y) < .01);
    }
  }
});

test("3D-Gesten unterdrücken den anschließenden Klick und behalten beim Umschalten den Ausschnitt", () => {
  const gesture = controller();
  gesture.updateViewport(bounds, size, true);
  down(gesture, 1, 160, 150);
  down(gesture, 2, 240, 150);
  move(gesture, 2, 360, 140);
  gesture.pointerUp(2);
  move(gesture, 1, 201, 168);
  gesture.pointerUp(1);
  assert.ok(gesture.suppressClick());
  const chosen = gesture.camera;
  gesture.updateViewport(bounds, size, false);
  assert.deepEqual(gesture.camera, chosen);
  gesture.updateViewport(bounds, size, true);
  assert.deepEqual(gesture.camera, chosen);
  down(gesture, 1, 50, 50);
  gesture.pointerUp(1);
  assert.equal(gesture.suppressClick(), false);
});

const frameQueue = () => {
  let id = 0;
  const callbacks = new Map();
  return {
    request: (callback) => { callbacks.set(++id, callback); return id; },
    cancel: (frame) => callbacks.delete(frame),
    get pending() { return callbacks.size; },
    paint: () => {
      const frame = [...callbacks.values()];
      callbacks.clear();
      for (const callback of frame) callback();
    },
  };
};

test("Schnelle Pan-Ereignisse zeichnen je Frame nur die letzte Kamera ohne Bewegungen zu verlieren", () => {
  const gesture = controller();
  gesture.setCamera({ x: 0, y: 0, zoom: 3 });
  const frames = frameQueue();
  const painted = [];
  const scheduler = new BoardCameraFrameScheduler(() => painted.push({ ...gesture.camera }), frames.request, frames.cancel);
  down(gesture, 1, 200, 150);
  for (let x = 201; x <= 270; x++) {
    move(gesture, 1, x, 150);
    scheduler.request();
  }
  assert.equal(frames.pending, 1, "70 Pointer-Ereignisse dürfen nur einen Frame planen.");
  assert.equal(painted.length, 0, "Der Pointer-Handler selbst baut das Board nicht neu auf.");
  frames.paint();
  assert.deepEqual(painted, [gesture.camera]);
  samePoint(worldAt(painted[0], { x: 270, y: 150 }), { x: 0, y: 0 });
  for (let x = 271; x <= 285; x++) {
    move(gesture, 1, x, 160);
    scheduler.request();
  }
  frames.paint();
  assert.equal(painted.length, 2);
  assert.deepEqual(painted[1], gesture.camera);
});

test("Ein zusammengefasster Pinch nutzt beide neuesten Fingerpositionen und bleibt nach dem Loslassen stabil", () => {
  const gesture = controller();
  const frames = frameQueue();
  const painted = [];
  const scheduler = new BoardCameraFrameScheduler(() => painted.push({ ...gesture.camera }), frames.request, frames.cancel);
  down(gesture, 1, 150, 150);
  down(gesture, 2, 250, 150);
  for (let step = 1; step <= 30; step++) {
    move(gesture, 1, 150 - step, 150 + step);
    scheduler.request();
    move(gesture, 2, 250 + step, 150 + step);
    scheduler.request();
  }
  frames.paint();
  assert.equal(painted.length, 1);
  near(painted[0].zoom, 1.6);
  samePoint(worldAt(painted[0], { x: 200, y: 180 }), { x: 0, y: 0 });
  // The last position may arrive on pointerup before the next scheduled paint.
  move(gesture, 2, 290, 190);
  scheduler.request();
  gesture.pointerUp(1);
  gesture.pointerUp(2);
  scheduler.flush();
  assert.equal(frames.pending, 0);
  assert.deepEqual(painted[1], gesture.camera);
  frames.paint();
  assert.equal(painted.length, 2, "Nach dem Flush darf kein veralteter Frame die Endposition überschreiben.");
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), true);
});

test("Abmelden des Boards entfernt einen geplanten Frame, eine erneute Nutzung kann wieder zeichnen", () => {
  const frames = frameQueue();
  let paints = 0;
  const scheduler = new BoardCameraFrameScheduler(() => { paints++; }, frames.request, frames.cancel);
  scheduler.request();
  scheduler.cancel();
  frames.paint();
  assert.equal(paints, 0);
  assert.equal(frames.pending, 0);
  scheduler.request();
  frames.paint();
  assert.equal(paints, 1);
});

test("Ganze Insel zentriert auch versetzte Grenzen und zeigt sie in jedem Bildschirmformat vollständig", () => {
  const board = { x: -320, y: -230, width: 760, height: 640 };
  const fit = fitCamera(board);
  assert.deepEqual(fit, { x: 60, y: 90, zoom: 1 });
  for (const viewport of [size, { width: 320, height: 480 }, { width: 1024, height: 400 }]) {
    const metrics = cameraMetrics(board, viewport, fit);
    near(metrics.width / metrics.height, viewport.width / viewport.height, "Seitenverhältnis");
    assert.ok(metrics.width >= board.width - 1e-8);
    assert.ok(metrics.height >= board.height - 1e-8);
    const [left, top, width, height] = metrics.viewBox.split(" ").map(Number);
    near(left + width / 2, fit.x, "horizontale Mitte");
    near(top + height / 2, fit.y, "vertikale Mitte");
    assert.ok(left <= board.x + 1e-8 && top <= board.y + 1e-8);
    assert.ok(left + width >= board.x + board.width - 1e-8);
    assert.ok(top + height >= board.y + board.height - 1e-8);
  }
});

test("Zoomen hält das Landschaftsdetail unter dem gewählten Bildschirmanker", () => {
  const before = { x: 0, y: 0, zoom: 2 };
  const anchor = { x: 250, y: 100 };
  const after = zoomCamera(before, bounds, size, 1.5, anchor);
  near(after.zoom, 3);
  samePoint(worldAt(after, anchor), worldAt(before, anchor));
});

test("Pinch verbindet den Zoom mit der Bewegung des Fingermittelpunkts", () => {
  const before = fitCamera(bounds);
  const from = { x: 200, y: 150 };
  const to = { x: 220, y: 170 };
  const after = transformCamera(before, bounds, size, 2, from, to);
  near(after.zoom, 2);
  samePoint(worldAt(after, to), worldAt(before, from));
});

test("Verschieben folgt dem Finger in CSS-Pixeln bei unterschiedlichen Zoomstufen", () => {
  for (const viewport of [size, { width: 300, height: 400 }, { width: 600, height: 220 }]) {
    for (const zoom of [MIN_BOARD_ZOOM, 1, 2, 4, 6]) {
      const before = { ...fitCamera(bounds), zoom };
      const from = { x: viewport.width / 2, y: viewport.height / 2 };
      for (const [dx, dy] of [[20, 0], [-20, 0], [0, 16], [0, -16]]) {
        const to = { x: from.x + dx, y: from.y + dy };
        const after = panCamera(before, bounds, viewport, dx, dy);
        near(after.zoom, zoom);
        samePoint(worldAt(after, to, viewport), worldAt(before, from, viewport));
      }
    }
  }
});

test("Die Zoomgrenzen lassen den gewählten Mittelpunkt beim Herauszoomen bestehen", () => {
  const fit = fitCamera(bounds);
  const maximum = zoomCamera(fit, bounds, size, 1e6);
  near(maximum.zoom, 6);
  const minimum = zoomCamera({ x: 100, y: 50, zoom: 4 }, bounds, size, 1e-6);
  assert.deepEqual(minimum, { x: 100, y: 50, zoom: MIN_BOARD_ZOOM });
  const wider = zoomCamera(fit, bounds, size, 1 / 1.35);
  const wideMetrics = cameraMetrics(bounds, size, wider);
  assert.ok(wider.zoom < fit.zoom);
  assert.ok(wideMetrics.width > bounds.width && wideMetrics.height > bounds.height);
  assert.deepEqual(zoomCamera(wider, bounds, size, 1 / 1.35), { ...fit, zoom: MIN_BOARD_ZOOM });
});

test("Auch bei extremem Verschieben bleibt ein Teil der Karte in Sicht", () => {
  const fit = fitCamera(bounds);
  for (const viewport of [size, { width: 300, height: 400 }, { width: 600, height: 220 }]) {
    for (const zoom of [MIN_BOARD_ZOOM, 1, 2, 6]) {
      const clamped = panCamera({ ...fit, zoom }, bounds, viewport, -1e6, 1e6);
      const { width, height } = cameraMetrics(bounds, viewport, clamped);
      assert.ok(clamped.x > fit.x && clamped.y < fit.y, "Beide Achsen lassen sich verschieben.");
      assert.ok(bounds.x + bounds.width - (clamped.x - width / 2) >= Math.min(bounds.width, width) / 2);
      assert.ok(clamped.y + height / 2 - bounds.y >= Math.min(bounds.height, height) / 2);
      assert.deepEqual(constrainCamera(clamped, bounds, viewport), clamped);
    }
  }
});

test("Zusammenziehen zeigt mehr Meer und behält die weite Ansicht beim Bildschirmwechsel", () => {
  const gesture = controller();
  down(gesture, 1, 150, 150);
  down(gesture, 2, 250, 150);
  move(gesture, 2, 215, 150);
  gesture.pointerUp(2);
  gesture.pointerUp(1);
  near(gesture.camera.zoom, .65);
  samePoint(worldAt(gesture.camera, { x: 182.5, y: 150 }), fitCamera(bounds));
  const overview = { ...gesture.camera };

  const portrait = { width: 300, height: 400 };
  gesture.updateViewport(bounds, portrait);
  assert.deepEqual(gesture.camera, overview);
  const wide = cameraMetrics(bounds, portrait, gesture.camera);
  assert.ok(wide.width > bounds.width && wide.height > bounds.height);
  gesture.setCamera(fitCamera(bounds));
  assert.deepEqual(gesture.camera, fitCamera(bounds));
});

test("Bildschirmwechsel erhält tatsächliche Vergrößerung und Weltmittelpunkt statt den relativen Zoomfaktor", () => {
  const gesture = controller();
  gesture.setCamera({ x: 60, y: -40, zoom: 3 });
  const scale = cameraMetrics(bounds, size, gesture.camera).scale;
  const portrait = { width: 300, height: 400 };
  gesture.updateViewport(bounds, portrait);
  samePoint(gesture.camera, { x: 60, y: -40 });
  near(cameraMetrics(bounds, portrait, gesture.camera).scale, scale);
  near(gesture.camera.zoom, 4, "Relativer Zoom wird an die neue Übersicht angepasst");
  gesture.updateViewport(bounds, size);
  assert.deepEqual(gesture.camera, { x: 60, y: -40, zoom: 3 });
});

test("Ein- und Ausblenden der Bauvorschau ändert die Höhe ohne Zoomsprung oder Kameraverschiebung", () => {
  const gesture = controller();
  gesture.setCamera({ x: 60, y: -40, zoom: 3 });
  const before = { ...gesture.camera };
  const scale = cameraMetrics(bounds, size, before).scale;
  const withPreview = { width: size.width, height: 200 };
  gesture.updateViewport(bounds, withPreview);
  samePoint(gesture.camera, before);
  near(cameraMetrics(bounds, withPreview, gesture.camera).scale, scale);
  near(gesture.camera.zoom, 4.5);
  gesture.updateViewport(bounds, size);
  assert.deepEqual(gesture.camera, before);
});

test("Die zentrierte Gesamtübersicht passt sich beim Resize vollständig an und Reset wirkt auch mit Bauvorschau", () => {
  const gesture = controller();
  const portrait = { width: 300, height: 400 };
  gesture.updateViewport(bounds, portrait);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
  const overview = cameraMetrics(bounds, portrait, gesture.camera);
  assert.ok(overview.width >= bounds.width && overview.height >= bounds.height);
  gesture.setCamera({ x: 60, y: -40, zoom: 3 });
  const withPreview = { width: 300, height: 200 };
  gesture.updateViewport(bounds, withPreview);
  gesture.setCamera(fitCamera(bounds));
  assert.deepEqual(gesture.camera, fitCamera(bounds));
  const reset = cameraMetrics(bounds, withPreview, gesture.camera);
  assert.ok(reset.width >= bounds.width && reset.height >= bounds.height);
  gesture.updateViewport(bounds, size);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
});

test("Resize respektiert die Zoomgrenzen, wenn die bisherige Vergrößerung nicht in den neuen Bereich passt", () => {
  const gesture = controller();
  gesture.setCamera({ x: 60, y: -40, zoom: 5 });
  const smaller = { width: 200, height: 150 };
  gesture.updateViewport(bounds, smaller);
  near(gesture.camera.zoom, 6);
  samePoint(gesture.camera, { x: 60, y: -40 });
  assert.deepEqual(constrainCamera(gesture.camera, bounds, smaller), gesture.camera);
  const larger = { width: 2400, height: 1800 };
  gesture.updateViewport(bounds, larger);
  near(gesture.camera.zoom, 5 / 6);
  samePoint(gesture.camera, { x: 60, y: -40 });
  gesture.updateViewport(bounds, { width: 4800, height: 3600 });
  assert.deepEqual(gesture.camera, { x: 60, y: -40, zoom: MIN_BOARD_ZOOM });
  gesture.updateViewport(bounds, size);
  assert.deepEqual(gesture.camera, { x: 60, y: -40, zoom: 5 }, "Ein vorübergehendes Größenlimit darf die zuvor gewählte Kamera nicht verlieren.");
});

test("Ein Tap während eines vorübergehenden Resize-Limits erhält die bisher gewählte Kamera", () => {
  const gesture = controller();
  const before = { x: 60, y: -40, zoom: 5 };
  gesture.setCamera(before);
  const smaller = { width: 200, height: 150 };
  gesture.updateViewport(bounds, smaller);
  near(gesture.camera.zoom, 6);
  down(gesture, 1, 100, 75);
  gesture.pointerUp(1);
  assert.equal(gesture.suppressClick(), false);
  gesture.updateViewport(bounds, size);
  assert.deepEqual(gesture.camera, before);
});

test("Bewusstes Verschieben nach Resize übernimmt die tatsächlich sichtbare Kamera als neue Wahl", () => {
  const gesture = controller();
  gesture.setCamera({ x: 60, y: -40, zoom: 5 });
  const smaller = { width: 200, height: 150 };
  gesture.updateViewport(bounds, smaller);
  down(gesture, 1, 100, 75);
  move(gesture, 1, 130, 75);
  gesture.pointerUp(1);
  const selectedCamera = { ...gesture.camera };
  const selectedScale = cameraMetrics(bounds, smaller, selectedCamera).scale;
  gesture.updateViewport(bounds, size);
  samePoint(gesture.camera, selectedCamera);
  near(cameraMetrics(bounds, size, gesture.camera).scale, selectedScale);
  near(gesture.camera.zoom, 3, "Nach einer Geste bleibt die neue tatsächlich gewählte Vergrößerung erhalten.");
});

test("Ein gezielter Tap mit kleinem Fingerzittern bleibt eine Auswahl und verändert die Kamera nicht", () => {
  const gesture = controller();
  gesture.setCamera({ x: 0, y: 0, zoom: 2 });
  const before = { ...gesture.camera };
  assert.deepEqual(down(gesture, 1, 140, 120).capture, [], "Ein Tap braucht keine explizite Pointer-Erfassung.");
  move(gesture, 1, 144, 123);
  assert.equal(gesture.previewCamera, null);
  gesture.pointerUp(1);
  assert.deepEqual(gesture.camera, before);
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), false);
});

test("Doppeltipp in 2D zoomt nach unten hinein und nach oben heraus, ohne den Anker zu verschieben oder etwas auszuwählen", () => {
  const gesture = controller();
  const anchor = { id: 2, x: 245, y: 140 };
  const before = gesture.setCamera({ x: 30, y: 20, zoom: 2 }).camera;
  tap(gesture);
  assert.ok(gesture.pendingTap);
  gesture.pointerDown(anchor, true, 200);
  assert.equal(gesture.pendingTap, null);
  assert.equal(move(gesture, 2, 245, 134).interactionActive, false);
  assert.equal(gesture.previewCamera, null);
  const up = move(gesture, 2, 249, 50);
  assert.deepEqual(up.capture, [2]);
  assert.ok(up.camera.zoom < before.zoom);
  samePoint(worldAt(up.camera, anchor), worldAt(before, anchor));
  const back = move(gesture, 2, 260, 140);
  near(back.camera.zoom, before.zoom);
  const down = move(gesture, 2, 250, 210);
  assert.ok(down.camera.zoom > before.zoom);
  samePoint(worldAt(down.camera, anchor), worldAt(before, anchor));
  gesture.pointerUp(2, 600);
  assert.deepEqual(gesture.camera, down.camera);
  assert.equal(gesture.pendingTap, null);
  assert.equal(gesture.suppressClick(), true);
  assert.equal(gesture.suppressClick(false), false);
});

test("Ein zweiter Tipp ohne Ziehen bleibt eine Auswahl und verändert die Kamera nicht", () => {
  const gesture = controller();
  tap(gesture);
  gesture.pointerDown({ id: 2, x: 236, y: 145 }, true, 140);
  move(gesture, 2, 235, 140);
  gesture.pointerUp(2, 200);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
  assert.equal(gesture.pendingTap, null);
  assert.equal(gesture.suppressClick(), false);
});

test("Der Einhandzoom hält in 3D den Boden unter dem zweiten Tipp auch beim Richtungswechsel fest", () => {
  const gesture = controller();
  gesture.updateViewport(bounds, size, true);
  const before = gesture.setCamera({ x: 70, y: -35, zoom: 1.5 }).camera;
  const anchor = { id: 2, x: 250, y: 120 };
  const ground = islandPoint(before, bounds, size, anchor);
  gesture.pointerDown({ id: 1, x: 236, y: 145 }, true, 0);
  move(gesture, 1, 237, 141);
  assert.equal(gesture.previewCamera, null);
  gesture.pointerUp(1, 60);
  gesture.pointerDown(anchor, true, 180);
  for (const dy of [12, 45, 80, 120, 25, 0, -50]) {
    const { camera } = move(gesture, 2, anchor.x + 5, anchor.y + dy);
    near(camera.zoom, before.zoom * 2 ** (dy / 120));
    const point = islandPoint(camera, bounds, size, anchor);
    assert.ok(Math.hypot(point.x - ground.x, point.y - ground.y) < .01);
  }
  gesture.pointerUp(2, 650);
  assert.equal(gesture.suppressClick(), true);
  assert.equal(gesture.pendingTap, null);
});

test("Nur zwei nahe, zeitlich passende Touchkontakte in derselben Ansicht starten den Einhandzoom", () => {
  for (const scenario of ["viewChange", "mouse", "long", "late", "far", "blur", "sideways"]) {
    const gesture = controller();
    const duration = scenario === "long" ? 600 : 60;
    tap(gesture, duration);
    if (scenario === "viewChange") gesture.updateViewport(bounds, size, true);
    if (scenario === "blur") gesture.cancelAll();
    const x = scenario === "far" ? 100 : 236;
    const gap = scenario === "late" ? 500 : 90;
    gesture.pointerDown({ id: 2, x, y: 145 }, scenario !== "mouse", duration + gap);
    if (scenario === "sideways") move(gesture, 2, x + 24, 146);
    const result = move(gesture, 2, x, 75);
    assert.equal(result.camera.zoom, 1, scenario);
    assert.notEqual(result.camera.y, 0, scenario);
  }
});

test("Einhandzoom kann an beiden Grenzen sofort umkehren und nahtlos in einen Pinch wechseln", () => {
  const gesture = controller();
  tap(gesture);
  gesture.pointerDown({ id: 2, x: 236, y: 145 }, true, 160);
  near(move(gesture, 2, 236, 600).camera.zoom, MAX_BOARD_ZOOM);
  assert.ok(move(gesture, 2, 236, 595).camera.zoom < MAX_BOARD_ZOOM);
  near(move(gesture, 2, 236, 100).camera.zoom, MIN_BOARD_ZOOM);
  const before = move(gesture, 2, 236, 200).camera;
  assert.ok(before.zoom > MIN_BOARD_ZOOM);
  assert.deepEqual(gesture.pointerDown({ id: 3, x: 136, y: 200 }, true, 700).camera, before);
  near(move(gesture, 3, 86, 200).camera.zoom, before.zoom * 1.5);
  gesture.pointerUp(3);
  near(move(gesture, 2, 236, 130).camera.zoom, before.zoom * 1.5);
  gesture.pointerCancel(2);
  assert.equal(gesture.pendingTap, null);
  assert.equal(gesture.interactionActive, false);
});

test("Die 2D-Touchvorschau folgt ab zwei Pixeln dem Finger und geht bei acht Pixeln nahtlos ins Verschieben über", () => {
  const gesture = controller();
  const start = { id: 1, x: 140, y: 120 };
  const before = gesture.setCamera({ x: 12, y: 18, zoom: 3 }).camera;
  gesture.pointerDown(start, true);
  move(gesture, 1, 141.99, 120);
  assert.equal(gesture.previewCamera, null);
  for (const dx of [2, 5, 7.99]) {
    const point = { x: start.x + dx, y: start.y };
    const result = move(gesture, 1, point.x, point.y);
    assert.deepEqual(result, { camera: before, capture: [], interactionActive: false });
    samePoint(worldAt(gesture.previewCamera, point), worldAt(before, start));
  }
  move(gesture, 1, 141, 120);
  assert.equal(gesture.previewCamera, null);
  move(gesture, 1, 147, 120);
  const drag = move(gesture, 1, 148, 120);
  assert.equal(gesture.previewCamera, null);
  assert.equal(drag.interactionActive, true);
  assert.deepEqual(drag.capture, [1]);
  samePoint(worldAt(drag.camera, { x: 148, y: 120 }), worldAt(before, start));
  gesture.pointerUp(1);
  assert.equal(gesture.suppressClick(), true);
});

test("Tap, Abbruch und Fensterwechsel verwerfen die Vorschau und erhalten die Kamera über ein vorübergehendes Zoomlimit", () => {
  for (const finish of ["pointerUp", "pointerCancel", "lostPointerCapture", "cancelAll"]) {
    const gesture = controller();
    const chosen = gesture.setCamera({ x: 60, y: -40, zoom: 5 }).camera;
    gesture.updateViewport(bounds, { width: 200, height: 150 });
    const limited = gesture.camera;
    gesture.pointerDown({ id: 1, x: 100, y: 75 }, true);
    move(gesture, 1, 104, 78);
    assert.ok(gesture.previewCamera);
    gesture[finish](1);
    assert.equal(gesture.previewCamera, null);
    assert.deepEqual(gesture.camera, limited);
    assert.equal(gesture.suppressClick(), finish !== "pointerUp");
    gesture.updateViewport(bounds, size);
    assert.deepEqual(gesture.camera, chosen);
  }
});

test("Ein zweiter Finger verankert den Pinch direkt auf der sichtbaren Vorschau", () => {
  const gesture = controller();
  const start = { id: 1, x: 150, y: 150 };
  const anchor = worldAt(gesture.camera, start);
  gesture.pointerDown(start, true);
  move(gesture, 1, 155, 150);
  const preview = gesture.previewCamera;
  const pinch = down(gesture, 2, 255, 150);
  assert.equal(gesture.previewCamera, null);
  assert.deepEqual(pinch, { camera: preview, capture: [1, 2], interactionActive: true });
  move(gesture, 2, 305, 150);
  near(gesture.camera.zoom, 1.5);
  samePoint(worldAt(gesture.camera, { x: 155, y: 150 }), anchor);
});

test("Ein Wechsel der Anzeige verwirft die Vorschau und 3D behält die normale Bewegungsschwelle", () => {
  const gesture = controller();
  gesture.pointerDown({ id: 1, x: 100, y: 75 }, true);
  move(gesture, 1, 105, 75);
  assert.ok(gesture.previewCamera);
  gesture.updateViewport(bounds, { width: 300, height: 400 }, true);
  assert.equal(gesture.previewCamera, null);
  move(gesture, 1, 110, 75);
  assert.equal(gesture.previewCamera, null);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
});

test("Verschieben sperrt alle Klicks beim Loslassen bis zu einem neuen gezielten Tap", () => {
  const gesture = controller();
  gesture.setCamera({ x: 0, y: 0, zoom: 2 });
  down(gesture, 1, 140, 120);
  assert.deepEqual(move(gesture, 1, 160, 120).capture, [1], "Eine erkannte Verschiebegeste erfasst ihren Pointer.");
  assert.equal(gesture.interactionActive, true);
  assert.notEqual(gesture.camera.x, 0);
  gesture.pointerUp(1);
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), true);
  assert.equal(gesture.suppressClick(), true, "Auch ein nachfolgender Kompatibilitätsklick bleibt gesperrt.");
  assert.equal(gesture.suppressClick(false), false, "Tastaturbedienung bleibt nach einer Geste möglich.");
  assert.equal(gesture.suppressClick(), true, "Die Tastatur hebt die Sperre für alte Pointer-Klicks nicht auf.");
  down(gesture, 2, 140, 120);
  gesture.pointerUp(2);
  assert.equal(gesture.suppressClick(), false);
});

test("Pinch sperrt auch den letzten Finger nach dem Loslassen des anderen Fingers", () => {
  for (const firstReleased of [1, 2]) {
    const gesture = controller();
    down(gesture, 1, 150, 150);
    assert.deepEqual(down(gesture, 2, 250, 150).capture, [1, 2], "Pinch erfasst beide Finger bis zum Ende.");
    move(gesture, 2, 300, 150);
    assert.ok(gesture.camera.zoom > 1);
    gesture.pointerUp(firstReleased);
    assert.equal(gesture.interactionActive, true);
    assert.equal(gesture.suppressClick(), true);
    const remaining = firstReleased === 1 ? 2 : 1;
    move(gesture, remaining, remaining === 1 ? 170 : 320, 160);
    gesture.pointerUp(remaining);
    assert.equal(gesture.interactionActive, false);
    assert.equal(gesture.suppressClick(), true);
    down(gesture, 3, 200, 150);
    gesture.pointerUp(3);
    assert.equal(gesture.suppressClick(), false);
  }
});

test("Schon ein zweiter Finger ohne Bewegung macht die komplette Geste auswahlsicher", () => {
  const gesture = controller();
  down(gesture, 1, 150, 150);
  down(gesture, 2, 250, 150);
  gesture.pointerUp(2);
  gesture.pointerUp(1);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
  assert.equal(gesture.suppressClick(), true);
});

test("Pointer-Abbruch und verlorene Erfassung verhindern eine Auswahl, ein späterer Tap funktioniert", () => {
  for (const cancel of ["pointerCancel", "lostPointerCapture"]) {
    const gesture = controller();
    down(gesture, 1, 200, 150);
    gesture[cancel](1);
    assert.equal(gesture.interactionActive, false);
    assert.equal(gesture.suppressClick(), true);
    down(gesture, 2, 200, 150);
    gesture.pointerUp(2);
    assert.equal(gesture.suppressClick(), false);
  }
});

test("Automatischer Verlust der Pointer-Erfassung nach einem vollständigen Tap sperrt diesen nicht", () => {
  const gesture = controller();
  down(gesture, 1, 200, 150);
  gesture.pointerUp(1);
  gesture.lostPointerCapture(1);
  gesture.pointerCancel(99);
  move(gesture, 99, 1000, 1000);
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), false);
  assert.deepEqual(gesture.camera, fitCamera(bounds));
});

test("Abbruch eines Pinch-Fingers hält auch den verbleibenden Finger für Auswahl gesperrt", () => {
  const gesture = controller();
  down(gesture, 1, 150, 150);
  down(gesture, 2, 250, 150);
  gesture.pointerCancel(2);
  assert.equal(gesture.interactionActive, true);
  gesture.pointerUp(1);
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), true);
});

test("Fensterwechsel beendet alle Finger ohne einen späteren Klick oder eine hängende Geste", () => {
  const gesture = controller();
  down(gesture, 1, 150, 150);
  down(gesture, 2, 250, 150);
  gesture.cancelAll();
  assert.equal(gesture.interactionActive, false);
  assert.equal(gesture.suppressClick(), true);
  const camera = { ...gesture.camera };
  move(gesture, 1, 400, 300);
  gesture.pointerUp(2);
  assert.deepEqual(gesture.camera, camera);
  assert.equal(gesture.suppressClick(), true);
  down(gesture, 3, 200, 150);
  gesture.pointerUp(3);
  assert.equal(gesture.suppressClick(), false);
});
