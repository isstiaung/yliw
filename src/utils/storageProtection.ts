/**
 * Keeping the browser from clearing the calendar.
 *
 * Browsers may delete a site's data when space runs low, and Safari does so
 * after about a week without a visit. Persistent storage opts out, and an
 * installed app is far less likely to be cleared.
 */

let asked = false;

/**
 * Ask for persistent storage, once per visit. Call it when there is something
 * worth keeping: Chrome and Safari decide quietly, but Firefox shows a prompt,
 * which would make no sense to someone who has typed nothing yet.
 */
export async function requestPersistence(): Promise<void> {
  if (asked || typeof navigator === 'undefined' || !navigator.storage?.persist) return;
  asked = true;
  try {
    if (!(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    // An extra safeguard; the backup reminder covers those who go without.
  }
}

export async function isPersisted(): Promise<boolean> {
  try {
    return (await navigator.storage?.persisted?.()) ?? false;
  } catch {
    return false;
  }
}

/* ---- install prompt -----------------------------------------------------
   Chromium fires this once, soon after load, on whichever page is open. It is
   kept here until there is a button to use it. */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

let installPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const setPrompt = (event: InstallPromptEvent | null) => {
  installPrompt = event;
  listeners.forEach(notify => notify());
};

export function watchInstallPrompt(): () => void {
  const onPrompt = (event: Event) => {
    event.preventDefault();
    setPrompt(event as InstallPromptEvent);
  };
  const onInstalled = () => setPrompt(null);
  window.addEventListener('beforeinstallprompt', onPrompt);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt);
    window.removeEventListener('appinstalled', onInstalled);
  };
}

export const subscribeInstall = (onChange: () => void) => {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
};
export const canInstall = () => installPrompt !== null;

export async function install(): Promise<void> {
  const event = installPrompt;
  setPrompt(null); // each one can only be used once
  await event?.prompt();
}

/** Safari on any Apple device, which has no install prompt to offer. */
export const isSafari = () =>
  /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
export const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches;
