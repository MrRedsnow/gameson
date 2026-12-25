import {
  AmbientSchedule, ambientRandom, ambientSceneValid, ambientSheep, createAmbientScene,
  isAmbientIceActor, isAmbientSeaActor, type AmbientGame, type AmbientKind, type AmbientScene,
} from "@/lib/catan-ambient";
import {
  ATMOSPHERE_CLOUD_OPACITY, AtmosphereClock, atmosphereCloudFrame, atmosphereFogFrame,
  atmosphereSurfFrame, createAtmosphere, type AtmosphereSpec,
} from "@/lib/catan-atmosphere";
import { cell, drawActor } from "./ambient-actors";
import { loadArt, type AmbientArt } from "./ambient-art";
import { MapCargo } from "./cargo";
import type { Painter, MapFrame, MapState, Sprite } from "./types";

// Offsets centre the painted alpha footprints within the four cloud atlas cells.
const cloudOffsets = [[3.987, 10.925], [0, 8.134], [3.668, 2.073], [.239, .797]];
function cloudCrop(sheet: Sprite, variant: number, shadow: boolean) {
  const [dx, dy] = cloudOffsets[variant + (shadow ? 2 : 0)];
  return {
    x: (variant * 100 + dx) * sheet.width / 200, y: ((shadow ? 130 : 30) + dy) * sheet.height / 200,
    width: sheet.width / 2, height: sheet.height / 5,
  };
}

// Screen-space snow keeps the two original CSS tile patterns, speeds and phases.
const snowfall = [
  { width: 211, height: 166, period: 13000, delay: 5000, opacity: .56, color: "#effbff", flakes: [[29, 39, 1], [126, 113, 1.2], [174, 62, .7]] },
  { width: 187, height: 139, period: 18000, delay: 9000, opacity: .4, color: "#d7e9f4", flakes: [[68, 25, .65], [161, 92, .9]] },
];

/** Shares the map's frame loop. Only the resting flock is needed in battery mode. */
export class MapAmbient {
  private art: AmbientArt = {};
  private revision = 0;
  private liveArt?: "ready" | "loading" | (() => AmbientArt);
  private readonly compact = window.matchMedia("(max-width: 639px)");
  private clock = new AtmosphereClock();
  private schedule?: AmbientSchedule;
  private random = ambientRandom("");
  private game?: AmbientGame;
  private weather?: AtmosphereSpec;
  private fogVisible = false;
  private nextCheck = 0;
  private scenes: AmbientScene[] = [];
  private preview?: AmbientKind;
  private previewed = false;
  private sheep: ReturnType<typeof ambientSheep> = [];

  private cargo: MapCargo;

  constructor(private p: Painter) { this.cargo = new MapCargo(p); }

  async prepare(state: MapState) {
    const revision = ++this.revision;
    const upload = await loadArt(this.p, state.winter, state.ambient);
    if (this.revision !== revision) return;
    for (const sheet of Object.values(this.art)) this.p.release(sheet);
    this.art = upload();
    this.liveArt = state.ambient ? "ready" : undefined;
    this.nextCheck = 0;
    this.previewed = false;
  }

  pause() { this.clock.pause(); }

  dispose() {
    this.revision++;
    this.schedule?.dispose();
    this.cargo.dispose();
    for (const sheet of Object.values(this.art)) this.p.release(sheet);
    this.art = {};
    this.liveArt = undefined;
  }

  private update(state: MapState, frame: MapFrame) {
    const { game, ambient, visible, winter, previewKind } = state;
    if (game !== this.game) {
      if (game.id !== this.game?.id) {
        this.schedule?.dispose();
        this.schedule = undefined;
        this.scenes = [];
        this.weather = undefined;
        this.clock = new AtmosphereClock();
        this.fogVisible = false;
      }
      this.sheep = ambientSheep(game.board);
      this.schedule?.prune(scene => ambientSceneValid(scene, game));
      this.nextCheck = 0;
      this.game = game;
    }
    if (!ambient || !visible || frame.reduced) {
      this.pause();
      if (this.schedule) {
        this.schedule.dispose();
        this.schedule = undefined;
        this.scenes = [];
      }
      return;
    }
    if (frame.interacting || state.menuOpen) { this.pause(); return; }
    if (!this.liveArt) {
      // Entering the living view after a cold start in battery mode.
      const revision = this.revision;
      this.liveArt = "loading";
      void loadArt(this.p, winter, true, this.art.ambient).then(upload => {
        if (this.revision === revision) this.liveArt = upload;
      });
      return;
    }
    if (this.liveArt === "loading") return;
    if (typeof this.liveArt === "function") {
      this.art = this.liveArt();
      this.liveArt = "ready";
    }
    if (!this.schedule) {
      this.random = ambientRandom(game.id + ":ambient-motion");
      this.schedule = new AmbientSchedule(this.random);
      this.weather ??= createAtmosphere(game.board, state.bounds, game.id + ":atmosphere");
      this.nextCheck = 0;
      this.previewed = false;
    }
    const now = this.clock.sample(frame.now, true);
    if (this.preview !== previewKind) {
      this.preview = previewKind;
      this.previewed = false;
    } else if (now < this.nextCheck) return;
    const status = { available: true, blocked: frame.busy, mobile: this.compact.matches, winterEnabled: winter };
    const plan = (kind: AmbientKind) => {
      // Only the original cottages have chimneys.
      if (kind === "smoke" && state.buildingStyle !== "classic") return null;
      if ((kind === "sheep" && !this.art.ambient) || (kind === "sailboat" && !this.art.sailboat) ||
        (kind === "pirate_ship" && !this.art.pirate_ship) || (isAmbientIceActor(kind) && !this.art.ice)) return null;
      return createAmbientScene(kind, game, frame.viewport, this.random);
    };
    this.scenes = this.schedule.tick(now, status, plan);
    if (previewKind && !this.previewed && !frame.busy) {
      this.scenes = this.schedule.preview(previewKind, now, status, plan);
      this.previewed = this.scenes.some(scene => scene.kind === previewKind);
    }
    this.nextCheck = now + 800;
    for (const scene of this.scenes) this.nextCheck = Math.min(this.nextCheck, scene.startedAt + scene.duration);
  }

  private surf(weather: AtmosphereSpec) {
    const { crest, foam } = this.art;
    if (!crest || !foam) return;
    for (const spec of weather.surf) {
      const { tangent, outward, shore } = spec;
      const wave = atmosphereSurfFrame(spec, this.clock.elapsed);
      if (!wave.crestOpacity && !wave.foamOpacity) continue;
      this.p.land(false);
      const angle = Math.atan2(tangent.y, tangent.x);
      const side = tangent.x * outward.y - tangent.y * outward.x;
      const draw = (sprite: Sprite, offset: number, opacity: number, scale = 1) =>
        this.p.sprite(sprite, shore.x + outward.x * (offset + 3), shore.y + outward.y * (offset + 3),
          42 * scale, 12 * side, angle, opacity);
      draw(crest, wave.crestOffset, wave.crestOpacity);
      draw(foam, wave.foamOffset, wave.foamOpacity, wave.foamScale);
      this.p.land(null);
    }
  }

  draw(state: MapState, frame: MapFrame) {
    this.update(state, frame);
    const weather = this.schedule && this.weather;
    const { ambient, clouds } = this.art;
    const now = this.clock.elapsed;
    const mobile = this.compact.matches;
    const sky = weather && clouds ? weather.clouds.slice(0, mobile ? 1 : 2)
      .map(spec => atmosphereCloudFrame(spec, now, frame.scale, mobile)) : [];
    if (clouds && sky.length) {
      this.p.land(true);
      sky.forEach(({ point, width, opacity }, i) => this.p.sprite(clouds, point.x + 10, point.y + 12, width, width * .4,
        0, .055 * opacity / ATMOSPHERE_CLOUD_OPACITY, cloudCrop(clouds, i, true)));
      this.p.land(null);
    }
    if (weather && state.water && !state.winter) this.surf(weather);
    if (weather) this.cargo.draw(state, now / 1000);
    if (ambient) {
      const moving = this.scenes.find(scene => scene.kind === "sheep");
      const crop = cell(ambient, 4, 3, 8);
      for (const { hexId, sheepIndex, point } of this.sheep) {
        if (moving?.hexId === hexId && moving.sheepIndex === sheepIndex) continue;
        this.p.sprite(ambient, point.x, point.y - 18 * .22, sheepIndex % 2 ? -18 : 18, 18, 0, 1, crop,
          hexId === state.game.robberHex ? "#ebebeb" : "#fff");
      }
    }
    for (const scene of this.scenes) {
      if (scene.kind === "pedestrian" || (scene.kind === "smoke" && (state.buildingStyle !== "classic" || (state.menuOpen && state.winter)))) continue;
      const offshore = isAmbientSeaActor(scene.kind) || isAmbientIceActor(scene.kind);
      if (offshore) this.p.land(false);
      drawActor(this.p, this.art, state, scene, now, mobile);
      if (offshore) this.p.land(null);
    }
    if (!weather || !clouds) return;
    sky.forEach(({ point, width, opacity }, i) => this.p.sprite(clouds, point.x, point.y, width, width * .4, 0, opacity, cloudCrop(clouds, i, false)));
    if (weather.fog) {
      const fog = atmosphereFogFrame(weather.fog, now, state.previewAtmosphere);
      this.fogVisible = fog.opacity > 0 && (this.fogVisible || !frame.busy);
      if (this.fogVisible) {
        this.p.land(false);
        this.p.sprite(clouds, fog.point.x, fog.point.y, fog.width, fog.height, 0, fog.opacity, cloudCrop(clouds, 1, false));
        this.p.land(null);
      }
    }
  }

  // Roads sit above the fields, but behind the people walking along them.
  pedestrians(state: MapState, frame: MapFrame) {
    if (frame.reduced) return;
    for (const scene of this.scenes) if (scene.kind === "pedestrian")
      drawActor(this.p, this.art, state, scene, this.clock.elapsed, this.compact.matches);
  }

  snow(state: MapState, frame: MapFrame) {
    if (!state.winter || !state.ambient || !state.visible || state.menuOpen || frame.reduced || frame.busy || frame.interacting) return;
    for (const { width, height, period, delay, opacity, color, flakes } of snowfall) {
      const fall = (this.clock.elapsed + delay) % period / period * height;
      for (const [left, top, radius] of flakes) {
        for (let x = left; x < frame.screenWidth + 2; x += width)
          for (let y = top + fall - height; y < frame.screenHeight + 2; y += height)
            if (y > -2) this.p.circle(x, y, radius + .35, color, opacity);
      }
    }
  }
}
