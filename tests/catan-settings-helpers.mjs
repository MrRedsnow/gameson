import { expect } from "@playwright/test";

export const settingsPanel = (page) => page.locator('[data-catan-menu-panel="einstellungen"]');

export async function openSettings(page) {
  const panel = settingsPanel(page);
  if (!await panel.isVisible()) await page.getByRole("button", { name: "Einstellungen öffnen", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Einstellungen", exact: true })).toBeVisible();
  return panel;
}

export async function selectView(page, mode) {
  const panel = await openSettings(page);
  const option = panel.locator(`[data-catan-view-option="${mode}"]`);
  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await panel.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await expect(panel).toBeHidden();
}
