// Removing a choice restores the current default, including defaults set by the lobby or device.
export function storePreference(key: string, value: string | boolean | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}
