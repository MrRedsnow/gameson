// Browser regression QA against `node tests/catan-ux-preview.mjs`.
// The exported checks also accept the documented CUA Playwright surface.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export async function fixture(page, name, largeText = false) {
  await page.locator(".qa-controls summary").click();
  await page.getByLabel("Prüfsituation").selectOption(name);
  await page.getByLabel("Text 200%").setChecked(largeText);
  await page.getByLabel("Aktion ablehnen").uncheck();
  await page.getByLabel("Aktion blockieren").uncheck();
  await page.locator(".qa-controls summary").click();
}

async function flag(page, name, checked) {
  await page.locator(".qa-controls summary").click();
  await page.getByLabel(name).setChecked(checked);
  await page.locator(".qa-controls summary").click();
}

async function auditFrame(page, fittedBoard) {
  const result = await page.locator(".catan-play").evaluate((play) => {
    const expanded = play.classList.contains("is-board-expanded");
    const box = (element) => {
      const r = element.getBoundingClientRect();
      return { left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:r.width, height:r.height };
    };
    const visibleBox = (element) => {
      const r = box(element);
      r.left = Math.max(0, r.left); r.top = Math.max(0, r.top);
      r.right = Math.min(innerWidth, r.right); r.bottom = Math.min(innerHeight, r.bottom);
      for (let p = element.parentElement; p; p = p.parentElement) {
        const style = getComputedStyle(p); const clip = box(p);
        const left = clip.left + p.clientLeft;
        const top = clip.top + p.clientTop;
        if (style.overflowX !== "visible") { r.left = Math.max(r.left, left); r.right = Math.min(r.right, left + p.clientWidth); }
        if (style.overflowY !== "visible") { r.top = Math.max(r.top, top); r.bottom = Math.min(r.bottom, top + p.clientHeight); }
      }
      return r.right > r.left && r.bottom > r.top ? r : null;
    };
    const isVisible = (element) => {
      if (element.closest("[inert]")) return false;
      const style = getComputedStyle(element);
      return style.display !== "none" && style.visibility !== "hidden" && element.getBoundingClientRect().width;
    };
    const selector = '.catan-nav button, .is-game-menu[data-state="active"] button, .is-game-menu[data-state="active"] summary, .catan-island-dock button, .catan-board-controls button, .catan-island-tools button';
    const controls = [...play.querySelectorAll(selector)].filter(isVisible).map((element) => {
      const rect = visibleBox(element);
      const hit = rect && document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
      return { label:element.getAttribute("aria-label") ?? element.textContent, rect, covered:rect && !(element.contains(hit) || (element.disabled && hit?.contains(element))), height:box(element).height };
    }).filter((control) => control.rect);
    const overflow = [document.documentElement, play, ...play.querySelectorAll('.catan-status-bar, .catan-island-dock, .is-game-menu[data-state="active"], .catan-victim-choice, .catan-screen-heading')]
      .filter((element) => element.scrollWidth > element.clientWidth + 1).map((element) => element.className || element.tagName);
    const panel = play.querySelector('.is-game-menu[data-state="active"]');
    const dock = play.querySelector(".catan-island-dock");
    const toolbar = play.querySelector(".catan-island-toolbar");
    const toolbarVisible = toolbar && getComputedStyle(toolbar).visibility !== "hidden";
    const leftButtons = [...toolbar.querySelectorAll(".catan-board-controls button")].filter(isVisible).map(box);
    const rightButtons = [...toolbar.querySelectorAll(".catan-island-tools button")].filter(isVisible).map(box);
    const actions = toolbar.querySelector(".catan-screen-actions");
    const actionOverflow = [...actions.querySelectorAll("button")].filter(isVisible)
      .filter((button) => button.scrollWidth > button.clientWidth + 1).map((button) => button.textContent);
    const islandContext = play.querySelector(".catan-island-context:not(:empty)");
    const toggle = toolbar.querySelector(".catan-island-tools > .catan-fullscreen-toggle");
    const sound = toolbar.querySelector(".catan-island-tools > .catan-sound-toggle");
    const fit = toolbar.querySelector(".catan-map-overview");
    const nav = play.querySelector(".catan-nav");
    const navBounds = box(nav);
    const navStyle = getComputedStyle(nav);
    const navTabs = [...nav.querySelectorAll(".catan-nav-tab")];
    const navCorners = [[navTabs[0], "Left"], [navTabs.at(-1), "Right"]].flatMap(([tab, side]) => {
      const tabBounds = box(tab);
      const tabStyle = getComputedStyle(tab);
      const inlineEdge = side.toLowerCase();
      return ["Top", "Bottom"].map((end) => {
        const blockEdge = end.toLowerCase();
        const radius = `border${end}${side}Radius`;
        return {
          blockGap:Math.abs(navBounds[blockEdge] - tabBounds[blockEdge]),
          inlineGap:Math.abs(navBounds[inlineEdge] - tabBounds[inlineEdge]),
          radiusGap:parseFloat(navStyle[radius]) - parseFloat(tabStyle[radius]),
        };
      });
    });
    return {
      controls, overflow, expanded, width:innerWidth, height:innerHeight,
      nav:navBounds, navCorners, hand:box(play.querySelector(".catan-hand-bar")), stage:box(play.querySelector(".catan-menu-stage")),
      panel:panel && box(panel), dock:dock && box(dock), canvas:box(play.querySelector(".catan-island-canvas")),
      world:box(play.querySelector(".catan-world")), sea:box(play.querySelector(".catan-world-sea")),
      viewport:box(play.querySelector(".catan-board-viewport")), board:box(play.querySelector(".catan-board")),
      toolbar:toolbarVisible && box(toolbar), leftButtons, rightButtons, actions:actions && actions.children.length && box(actions), actionOverflow,
      islandContext:islandContext && box(islandContext), fit:fit && isVisible(fit) && box(fit),
      toggle:toggle && isVisible(toggle) && box(toggle), sound:sound && isVisible(sound) && box(sound),
      toggleCount:play.querySelectorAll(".catan-fullscreen-toggle").length,
    };
  });
  const compact = !result.expanded && (result.width <= 600 || (result.width <= 1000 && result.height <= 500));
  const actionsBelow = compact && result.width <= 600 && result.height >= result.width;
  const sideRails = compact && result.width >= 480 && result.height <= 500 && result.width > result.height;
  const size = `${result.width}×${result.height}`;
  const context = `${size} ${result.expanded ? "fullscreen" : "normal"}`;
  assert.equal(result.overflow.length, 0, `Horizontal overflow: ${context}: ${result.overflow.join(", ")}`);
  assert.ok(result.nav.top >= 0 && result.height - result.nav.bottom >= 11, `Navigation needs clearance above the bottom edge: ${context}`);
  assert.ok(result.nav.left >= 17 && result.width - result.nav.right >= 17, `Navigation needs clearance from the side edges: ${context}`);
  for (const { blockGap, inlineGap, radiusGap } of result.navCorners) {
    assert.ok(blockGap > 0 && Math.abs(blockGap - inlineGap) <= 1 && Math.abs(blockGap - radiusGap) <= 1, `Edge tabs need an even inset around the navigation corners: ${context}`);
  }
  assert.equal(result.toggleCount, 1, `There must be one fullscreen toggle: ${context}`);
  const mapEdges = result.expanded ? { left:0, top:0, right:result.width, bottom:result.height } : result.world;
  for (const edge of ["left", "top", "right", "bottom"]) {
    assert.ok(Math.abs(result.viewport[edge] - mapEdges[edge]) <= 1, `Map must reach the ${edge} edge behind the HUD: ${context}`);
    assert.ok(Math.abs(result.sea[edge] - mapEdges[edge]) <= 1, `Sea must reach the ${edge} edge behind the HUD: ${context}`);
  }
  if (result.expanded) {
    for (const edge of ["left", "top", "right"]) {
      assert.ok(Math.abs(result.board[edge] - result.stage[edge]) <= 1, `Fullscreen fit must use the safe stage at its ${edge} edge: ${context}`);
    }
    assert.ok(result.board.bottom < result.stage.bottom && result.board.height >= 40, `Fullscreen fit must reserve space for the bottom controls: ${context}`);
    if (result.toolbar) assert.ok(result.fit && result.fit.left >= result.toolbar.left && result.fit.right <= result.toolbar.left + result.toolbar.width / 2, `Fullscreen map reset must stay at the bottom left: ${context}`);
  }
  if (compact && fittedBoard) {
    const stageEdges = sideRails ? ["top", "bottom"] : ["left", "top", "right"];
    for (const edge of stageEdges) {
      assert.ok(Math.abs(result.board[edge] - result.stage[edge]) <= 1, `Mobile fit must use the safe stage at its ${edge} edge: ${context}`);
    }
    assert.ok(result.board.height >= 63, `Mobile fit must keep a playable map: ${context}`);
    if (sideRails) {
      assert.ok(result.board.left >= result.rightButtons[0].right + 7 && result.board.right <= result.actions.left - 7, `Landscape fit must use the space between the control rails: ${context}`);
    } else if (result.toolbar.top - result.stage.top >= 64) {
      assert.ok(result.board.bottom <= result.toolbar.top + 1, `Mobile fit must reserve room for the controls: ${context}`);
    }
  }
  if (result.panel) {
    assert.ok(result.panel.top >= result.hand.bottom + 11, `Menu needs resource clearance: ${context}`);
    assert.ok(result.panel.bottom <= result.nav.top - 11, `Menu needs navigation clearance: ${context}`);
    assert.ok(result.panel.left >= result.stage.left + 11 && result.panel.right <= result.stage.right - 11, `Menu needs 12px side clearance: ${context}`);
    assert.ok(result.panel.width <= 561, `Menu exceeds 560px: ${context}`);
  }
  if (result.dock) {
    assert.ok(result.canvas.bottom <= result.dock.top + 1, `Map controls need dock clearance: ${context}`);
    assert.ok(result.dock.bottom <= result.nav.top + 1, `Dock overlaps navigation: ${context}`);
    assert.ok(result.viewport.height >= 40, `Map collapsed: ${context}`);
  }
  if (result.toolbar) {
    const baseline = result.toolbar.bottom - 8;
    assert.ok(result.toolbar.top >= result.hand.bottom, `Toolbar overlaps resources: ${context}`);
    assert.ok(result.toolbar.bottom <= result.nav.top + 1, `Toolbar overlaps navigation: ${context}`);
    const [view, reset] = result.leftButtons;
    assert.ok(result.leftButtons.length === 2 && result.fit, `Map view and reset must both be visible: ${context}`);
    assert.ok(view.bottom <= reset.top && Math.abs(view.left - reset.left) <= 1, `The view switch must sit above reset: ${context}`);
    const { toggle, sound } = result;
    assert.ok(toggle && sound, `The fullscreen and sound controls must be visible on the map: ${context}`);
    assert.ok(toggle.bottom <= sound.top && Math.abs(toggle.left - sound.left) <= 1, `The fullscreen toggle must sit above the sound control: ${context}`);
    if (compact) {
      const { actions, leftButtons, rightButtons, toolbar } = result;
      assert.equal(rightButtons.length, 2, `Mobile map tools must include fullscreen and sound: ${context}`);
      const row = [reset, sound];
      for (const [index, button] of row.entries()) {
        assert.ok(button.width >= 43 && button.height >= 43, `Mobile map and sound controls need 44px targets: ${context}`);
        assert.ok(Math.abs(button.bottom - row[0].bottom) <= 1, `Mobile map and sound controls need a shared row: ${context}`);
        if (index > 0) assert.ok(button.left >= row[index - 1].right, `Mobile map and sound controls must spread horizontally: ${context}`);
      }
      if (actions) {
        assert.ok(Math.abs(actions.bottom - baseline) <= 1, `Turn actions need the shared toolbar bottom edge: ${context}`);
        if (actionsBelow) {
          assert.ok(actions.top >= row[0].bottom, `Portrait turn actions need their own row below the map controls: ${context}`);
          assert.ok(Math.abs(actions.left + actions.right - toolbar.left - toolbar.right) <= 2, `Portrait turn actions must stay centered: ${context}`);
        } else {
          assert.ok(Math.abs(row[0].bottom - baseline) <= 1, `Landscape map controls and actions need a shared bottom edge: ${context}`);
          if (sideRails) {
            assert.ok(actions.left >= rightButtons[0].right + 7, `Short landscape turn actions must stay to the right of the map and sound controls: ${context}`);
            assert.deepEqual(result.actionOverflow, [], `Short landscape action labels must fit their buttons: ${context}`);
          } else {
            assert.ok(actions.left >= leftButtons.at(-1).right + 7 && actions.right <= rightButtons[0].left - 7, `Landscape turn actions must stay between map and sound controls: ${context}`);
          }
        }
      }
    } else {
      for (const buttons of [result.leftButtons, result.rightButtons]) {
        assert.ok(Math.abs(buttons.at(-1).bottom - baseline) <= 1, `Toolbar button columns need a shared bottom edge: ${context}`);
        for (let i = 1; i < buttons.length; i++) {
          assert.ok(buttons[i].top >= buttons[i - 1].bottom, `Toolbar buttons must stack vertically: ${context}`);
          assert.ok(Math.abs(buttons[i].left - buttons[i - 1].left) <= 1, `Toolbar button columns need a shared horizontal position: ${context}`);
        }
      }
      if (result.actions) {
        assert.ok(Math.abs(result.actions.bottom - baseline) <= 1, `Turn actions need the shared toolbar bottom edge: ${context}`);
        assert.ok(result.actions.left >= result.leftButtons[0].right + 7 && result.actions.right <= result.rightButtons[0].left - 7, `Turn actions must stay between button columns: ${context}`);
      }
    }
    if (result.islandContext) assert.ok(result.islandContext.bottom <= result.toolbar.top + 1, `Island context must stay above toolbar: ${context}`);
  }
  for (const control of result.controls) {
    assert.ok(!control.covered, `Control covered: ${context}: ${control.label}`);
    assert.ok(control.height >= 43, `Touch target too short: ${context}: ${control.label}`);
  }
  for (let i = 0; i < result.controls.length; i++) for (let j = i + 1; j < result.controls.length; j++) {
    const a = result.controls[i]; const b = result.controls[j];
    const width = Math.min(a.rect.right,b.rect.right) - Math.max(a.rect.left,b.rect.left);
    const height = Math.min(a.rect.bottom,b.rect.bottom) - Math.max(a.rect.top,b.rect.top);
    assert.ok(width <= 1 || height <= 1, `Controls overlap: ${context}: ${a.label} / ${b.label}`);
  }
  return { size, controls:result.controls.length };
}

export async function auditLayout(page, observe, { fittedBoard = false } = {}) {
  let failure;
  // Resizing a panel updates its ResizeObserver budget on the next frame.
  // Re-observe that frame before treating a transient geometry mismatch as a defect.
  for (let attempt = 0; attempt < 3; attempt++) {
    try { return await auditFrame(page, fittedBoard); }
    catch (error) {
      if (!observe) throw error;
      failure = error;
      await observe();
    }
  }
  throw failure;
}

async function zoomMap(page, observe) {
  const point = await page.locator(".catan-board").evaluate((board) => {
    const viewport = board.closest(".catan-board-viewport");
    const rect = board.getBoundingClientRect();
    for (const fy of [.5,.4,.6,.3,.7,.2,.8]) for (const fx of [.5,.4,.6,.25,.75,.1,.9]) {
      const x = rect.left + rect.width * fx; const y = rect.top + rect.height * fy;
      if (viewport.contains(document.elementFromPoint(x,y))) return {x,y};
    }
    return null;
  });
  assert.ok(point, "An exposed map point is needed for wheel zoom");
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -160);
  await observe?.();
}

async function selectRobberField(page, field, observe) {
  const border = field.locator(".catan-hex-border");
  for (let attempt = 0; attempt < 5; attempt++) {
    const point = await border.evaluate((polygon) => {
      const rect = polygon.getBoundingClientRect();
      const inverse = polygon.getScreenCTM().inverse();
      for (const fy of [.5,.2,.8,.05,.95]) for (const fx of [.5,.2,.8,.05,.95]) {
        const x = rect.left + rect.width * fx; const y = rect.top + rect.height * fy;
        const hit = document.elementFromPoint(x,y);
        if (hit?.closest(".catan-board-viewport") && polygon.isPointInFill(new DOMPoint(x,y).matrixTransform(inverse))) return {x,y};
      }
      return null;
    });
    if (point) { await page.mouse.click(point.x,point.y); await observe?.(); return; }
    // Enlarged context text can cover the fitted target. The shared toolbar
    // leaves a map gap where real zoom and pan gestures can expose it again.
    await zoomMap(page, observe);
    const geometry = await border.evaluate((polygon) => {
      const rect = polygon.getBoundingClientRect();
      const toolbar = polygon.closest(".catan-play").querySelector(".catan-island-toolbar").getBoundingClientRect();
      return {x:toolbar.left + toolbar.width / 2,y:toolbar.top + 4,dx:toolbar.left + toolbar.width / 2 - rect.left - rect.width / 2,dy:toolbar.top + 4 - rect.top - rect.height / 2};
    });
    await page.mouse.move(geometry.x,geometry.y); await page.mouse.down();
    await page.mouse.move(geometry.x + geometry.dx,geometry.y + geometry.dy,{steps:6}); await page.mouse.up();
    await observe?.();
  }
  assert.fail("Robber field needs an exposed pointer target after zooming and panning");
}

export async function checkRobber(page, { expanded, largeText, failureCases = false, scenario = "robber", observe }) {
  await fixture(page, scenario, largeText);
  if (expanded) await page.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
  await observe?.();
  const commit = page.getByRole("button", { name:"Räuber versetzen", exact:true });
  assert.equal(await commit.isEnabled(), false, "Robber needs an explicit field selection");
  assert.equal(await page.locator(".catan-board-selection").count(), 0, "Robber has no arrow selector");
  const before = await page.locator(".catan-robber-layer").getAttribute("data-catan-robber");
  const sequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  const field = page.getByRole("button", { name:/^Räuber auf Feld 5:/ });
  await selectRobberField(page, field, observe);
  await observe?.();
  assert.equal(await field.getAttribute("aria-pressed"), "true");
  assert.equal(await commit.isEnabled(), true);
  assert.equal(await page.locator(".catan-robber-layer").getAttribute("data-catan-robber"), before, "Selection must not move the robber");
  assert.equal(await page.locator(".catan-play").getAttribute("data-catan-sequence"), sequence);
  await auditLayout(page,observe);
  if (failureCases) {
    await flag(page, "Aktion blockieren", true);
    assert.equal(await commit.isEnabled(), false);
    assert.equal(await field.getAttribute("aria-disabled"), "true");
    await flag(page, "Aktion blockieren", false);
    await flag(page, "Aktion ablehnen", true);
    await commit.click();
    assert.equal(await field.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".catan-play").getAttribute("data-catan-sequence"), sequence);
    await flag(page, "Aktion ablehnen", false);
    await commit.click();
    assert.equal(await page.locator(".catan-robber-layer").getAttribute("data-catan-robber"), "4");
  }
}

export async function checkVictims(page, { expanded, largeText, failureCases = false, single = false, clickVisible, observe }) {
  await fixture(page, single ? "steal-single" : "steal", largeText);
  if (expanded) await page.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
  await observe?.();
  const choices = page.locator(".catan-victim-choice");
  const commit = page.getByRole("button", { name:"Karte stehlen", exact:true });
  assert.equal(await choices.count(), single ? 1 : 3);
  assert.equal(await commit.isEnabled(), false, "Even a single victim is never preselected");
  const sequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  // At 200% text a card can exceed a shallow scroll viewport. Click its visible
  // name instead of the center of the complete, partially clipped card.
  await choices.first().locator("strong").click();
  await observe?.();
  if (largeText && clickVisible && await choices.first().getAttribute("aria-pressed") !== "true") {
    const point = await choices.first().evaluate((button) => {
      const rect = button.getBoundingClientRect();
      let top = Math.max(0,rect.top), bottom = Math.min(innerHeight,rect.bottom);
      for (let parent = button.parentElement; parent; parent = parent.parentElement) {
        if (getComputedStyle(parent).overflowY === "visible") continue;
        const clip = parent.getBoundingClientRect(); top = Math.max(top,clip.top); bottom = Math.min(bottom,clip.bottom);
      }
      const x = rect.left + rect.width / 2, y = (top + bottom) / 2;
      return bottom > top && button.contains(document.elementFromPoint(x,y)) ? [x,y] : null;
    });
    assert.ok(point, "Victim needs a visible, unobstructed click area");
    await clickVisible(point);
    await observe?.();
  }
  assert.equal(await choices.first().getAttribute("aria-pressed"), "true");
  assert.equal(await commit.isEnabled(), true);
  assert.equal(await page.locator(".catan-play").getAttribute("data-catan-sequence"), sequence, "Selecting a person must not steal");
  await auditLayout(page,observe);
  if (failureCases) {
    await flag(page, "Aktion blockieren", true);
    assert.equal(await choices.first().isEnabled(), false);
    assert.equal(await commit.isEnabled(), false);
    await flag(page, "Aktion blockieren", false);
    await flag(page, "Aktion ablehnen", true);
    await commit.click();
    assert.equal(await choices.first().getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator(".catan-play").getAttribute("data-catan-sequence"), sequence);
    await flag(page, "Aktion ablehnen", false);
    await commit.click();
    assert.equal(await choices.count(), 0);
  }
}

export async function checkMenus(page, { expanded, largeText, observe }) {
  await fixture(page, "cards", largeText);
  if (expanded) await page.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
  await observe?.();
  const results = [];
  for (const id of ["karten", "bauen", "handel", "uebersicht"]) {
    const trigger = page.locator(`[data-catan-menu-trigger="${id}"]`);
    const panel = page.locator(`[data-catan-menu-panel="${id}"]`);
    await trigger.click();
    await observe?.();
    assert.equal(await panel.isVisible(), true);
    assert.equal(await panel.locator(".catan-screen-heading .catan-menu-close").isVisible(), true);
    results.push({menu:id, ...await auditLayout(page,observe)});
    await panel.getByRole("button", { name:"Menü schließen", exact:true }).click();
    assert.equal(await trigger.evaluate((element) => element === document.activeElement), true);
    await trigger.click();
    await trigger.click();
    assert.equal(await panel.isVisible(), false, "The active menu toggles closed");
  }
  return results;
}

export async function checkTurnStatus(page, { expanded, largeText, observe }) {
  await fixture(page, "roll", largeText);
  if (expanded) await page.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
  const status = page.locator(".catan-status-bar");
  const readStatus = async (name) => {
    await observe?.();
    assert.equal(await status.locator(".catan-status-hint").count(), 1);
    const result = await status.evaluate((bar) => {
      const player = bar.querySelector(".catan-status-identity .catan-status-player-name");
      const hand = bar.querySelector(".catan-status-identity [data-catan-status-player-hand]");
      const points = bar.querySelector(".catan-status-identity [data-catan-status-player-points]");
      const hint = bar.querySelector(".catan-status-hint");
      const dice = bar.querySelector(".catan-status-roll");
      const nameBox = player.getBoundingClientRect();
      const handBox = hand.getBoundingClientRect();
      const pointsBox = points.getBoundingClientRect();
      const hintBox = hint.getBoundingClientRect();
      const playerStyle = getComputedStyle(player);
      const nameBesideHand = nameBox.width > 0 && nameBox.right <= handBox.left + 1
        && nameBox.top < handBox.bottom && nameBox.bottom > handBox.top;
      const handBesidePoints = Math.abs(handBox.top - pointsBox.top) <= 1 && handBox.right <= pointsBox.left + 1;
      const identityBottom = Math.max(nameBox.bottom, handBox.bottom, pointsBox.bottom);
      const hintLineHeight = parseFloat(getComputedStyle(hint).lineHeight);
      return {
        name:player.textContent, fullName:player.title, width:innerWidth,
        clipped:player.scrollWidth > player.clientWidth + 1, ellipsis:playerStyle.textOverflow,
        sameRow:nameBesideHand && handBesidePoints,
        beforeDice:pointsBox.right <= dice.getBoundingClientRect().left + 1,
        action:hint.textContent.trim(),
        separateLine:hintBox.top >= identityBottom - 1 && hintBox.height <= hintLineHeight + 1,
        height:bar.getBoundingClientRect().height,
      };
    });
    assert.equal(result.name, name);
    assert.equal(result.fullName, name);
    assert.equal(result.ellipsis, "ellipsis");
    assert.ok(result.sameRow && result.beforeDice, "The active player's name and both counts fit on one row before the dice");
    assert.ok(result.action && result.separateLine, "A single action line sits below the active player");
    return result;
  };
  const initial = await readStatus("Anna");
  assert.equal(initial.action, "Jetzt würfeln");
  await page.getByRole("button", { name:"Würfeln", exact:true }).click();
  const rolled = await readStatus("Anna");
  assert.equal(rolled.action, "Hat eine 6 gewürfelt");
  await page.getByRole("button", { name:"Zug beenden", exact:true }).click();
  const next = await readStatus("Benjamin Alexander");
  assert.equal(next.action, "Muss würfeln");
  if (next.width === 320 && largeText) assert.ok(next.clipped, "A long name truncates at 200% text on a narrow screen");
  await flag(page, "Verbindung unterbrochen", true);
  const offline = await readStatus("Benjamin Alexander");
  assert.match(offline.action, /Verbindung unterbrochen/);
  for (const { height } of [rolled, next, offline]) assert.ok(Math.abs(height - initial.height) <= 1, "The status height stays fixed during live updates");
  await flag(page, "Verbindung unterbrochen", false);
}

export async function checkTransitions(page, options = {}) {
  for (const scenario of ["robber-after-seven","robber-after-knight"]) {
    await checkRobber(page, { ...options, expanded:false, largeText:false, failureCases:true, scenario });
    if (await page.locator(".catan-victim-choice").count()) {
      await page.locator(".catan-victim-choice").first().click();
      await options.observe?.();
      await page.getByRole("button", { name:"Karte stehlen", exact:true }).click();
      await options.observe?.();
    }
    const action = scenario === "robber-after-knight" ? "Würfeln" : "Zug beenden";
    assert.equal(await page.getByRole("button", { name:action, exact:true }).isVisible(), true, "Robber must return to the correct turn phase");
  }
  await checkVictims(page, { ...options, expanded:false, largeText:false, single:true, failureCases:true });
  await fixture(page,"steal",false);
  await page.locator(".catan-victim-choice").first().click();
  await options.observe?.();
  await page.locator(".qa-controls summary").click();
  await page.getByRole("button", { name:"Erste Opferauswahl entfernen", exact:true }).click();
  await page.locator(".qa-controls summary").click();
  await options.observe?.();
  assert.equal(await page.getByRole("button", { name:"Karte stehlen", exact:true }).isEnabled(), false, "Invalid victims must clear the selection");
}

async function checkMapUnderHud(page, { expanded, largeText, observe }) {
  await fixture(page, "rich", largeText);
  if (expanded) await page.getByRole("button", { name:"Insel im Vollbild öffnen", exact:true }).click();
  await observe();
  await auditLayout(page, observe, { fittedBoard:true });
  const board = page.locator(".catan-board");
  assert.equal(await board.getAttribute("data-zoom"), "1", "The overview starts at the fitted zoom level");
  const initial = await board.getAttribute("viewBox");
  const sequence = await page.locator(".catan-play").getAttribute("data-catan-sequence");
  for (let step = 0; step < 5; step++) await zoomMap(page, observe);
  assert.notEqual(await board.getAttribute("viewBox"), initial, "Zooming must change the board camera");
  const points = await page.locator(".catan-play").evaluate((play) => {
    const resources = play.querySelectorAll(".catan-hand-resource");
    const first = resources[0].getBoundingClientRect(); const second = resources[1].getBoundingClientRect();
    const footer = play.querySelector(".catan-island-toolbar>.catan-screen-actions");
    const actions = footer.getBoundingClientRect();
    const action = footer.querySelector("button").getBoundingClientRect();
    return [
      { label:"resource gap", x:(first.right + second.left) / 2, y:(first.top + first.bottom) / 2, dy:24 },
      { label:"action gap", x:(actions.left + actions.right) / 2, y:action.top > actions.top ? (actions.top + action.top) / 2 : action.top - 2, dy:-24 },
    ];
  });
  for (const point of points) {
    assert.ok(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x,y)?.closest(".catan-board-viewport")), point), `${point.label} must pass input to the map`);
    const before = await board.getAttribute("viewBox");
    await page.mouse.move(point.x, point.y); await page.mouse.down();
    await page.mouse.move(point.x + 24, point.y + point.dy, { steps:6 }); await page.mouse.up();
    await observe();
    assert.notEqual(await board.getAttribute("viewBox"), before, `Dragging in the ${point.label} must pan the map`);
    assert.equal(await page.locator(".catan-play").getAttribute("data-catan-sequence"), sequence, "Panning must not trigger a game action");
  }
  await page.getByRole("button", { name:"Ganze Insel anzeigen und zentrieren", exact:true }).click();
  await observe();
  assert.equal(await board.getAttribute("viewBox"), initial, "Reset must restore the fitted island");
  assert.ok(await page.getByRole("button", { name:"Zug beenden", exact:true }).isEnabled(), "The action remains usable over the map");
}

if (typeof process !== "undefined" && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({headless:true});
  try {
    for (const [width,height] of [[320,568],[390,844],[844,390],[1440,1000]]) for (const expanded of [false,true]) for (const largeText of [false,true]) {
      const page = await browser.newPage({viewport:{width,height}, reducedMotion:"reduce"});
      await page.addInitScript(() => Object.defineProperty(document,"fullscreenEnabled",{value:false}));
      await page.goto(process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
      const options = {expanded,largeText,failureCases:!largeText,clickVisible:([x,y]) => page.mouse.click(x,y),observe:() => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())))};
      await checkMapUnderHud(page, options);
      await checkRobber(page, options); await checkVictims(page, options); await checkMenus(page, options);
      if (width === 320 || width === 1440) await checkTurnStatus(page, options);
      await page.close();
    }
    for (const largeText of [false,true]) {
      const page = await browser.newPage({viewport:{width:568,height:320}, reducedMotion:"reduce"});
      await page.goto(process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
      const observe = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
      await checkMapUnderHud(page, { expanded:false, largeText, observe });
      if (largeText) {
        await fixture(page, "incoming", largeText);
        await observe();
        await auditLayout(page, observe);
      }
      await page.close();
    }
    const page = await browser.newPage({viewport:{width:390,height:844}, reducedMotion:"reduce"});
    await page.goto(process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002");
    await checkTransitions(page, { observe:() => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve()))) });
    console.log("Catan layout checks passed: five sizes, normal/fullscreen, 200% text, turn status, map panning behind the HUD, menu controls, map selection and confirmed theft.");
  } finally { await browser.close(); }
}
