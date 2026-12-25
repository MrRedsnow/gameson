// Regenerate the settings atlas from the board models with: node scripts/catan-building-previews.mjs
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const bundle = await build({
  stdin: {
    resolveDir: root,
    contents: `
      export { buildingGeometry, buildingYaw } from "./components/catan/three/pieces";
      export { lightIsland } from "./components/catan/three/daylight";
      export { PLAYER_COLORS } from "./lib/catan";
      export { buildingStyles } from "./lib/catan-rewards";
      export { Box3, DirectionalLight, HemisphereLight, Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer } from "three";
    `,
  },
  bundle: true, globalName: "Previews", write: false,
});

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const png = await page.evaluate(() => {
    const { buildingGeometry, buildingStyles, buildingYaw, PLAYER_COLORS, lightIsland, Box3, DirectionalLight, HemisphereLight,
      Mesh, MeshStandardMaterial, OrthographicCamera, Scene, Vector3, WebGLRenderer } = window.Previews;
    const kinds = ["settlement", "city"];
    const size = 256;
    const atlas = document.createElement("canvas");
    atlas.width = buildingStyles.length * size;
    atlas.height = kinds.length * size;
    const ctx = atlas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    const renderer = new WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(size * 3, size * 3);
    renderer.shadowMap.enabled = true;
    const scene = new Scene();
    const sun = new DirectionalLight();
    const sky = new HemisphereLight();
    lightIsland(sun, sky, "noon", false, true);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(2048);
    sun.shadow.normalBias = .12;
    sun.shadow.radius = 3;
    const distance = sun.position.length();
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: distance - 70, far: distance + 70 });
    sun.shadow.camera.updateProjectionMatrix();
    scene.add(sun, sky);
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: .88 });
    const camera = new OrthographicCamera();
    camera.position.set(0, 70, 130);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    for (const [row, kind] of kinds.entries()) for (const [column, style] of buildingStyles.entries()) {
      const geometry = buildingGeometry(kind, PLAYER_COLORS[1], false, true, style).rotateY(buildingYaw);
      // Fit the projected silhouette, including protruding flags, with a 5% margin.
      const projected = geometry.getAttribute("position").clone().applyMatrix4(camera.matrixWorldInverse);
      const bounds = new Box3().setFromBufferAttribute(projected);
      const { x, y } = bounds.getCenter(new Vector3());
      const span = bounds.getSize(new Vector3());
      const r = Math.max(span.x, span.y) / 1.8;
      Object.assign(camera, { left: x - r, right: x + r, top: y + r, bottom: y - r });
      camera.updateProjectionMatrix();
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, column * size, row * size, size, size);
      scene.remove(mesh);
      geometry.dispose();
    }
    return atlas.toDataURL().split(",")[1];
  });
  await writeFile(resolve(root, "public/catan/building-previews-3d-v1.png"), Buffer.from(png, "base64"));
} finally {
  await browser.close();
}
