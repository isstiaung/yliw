'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { FaArrowLeft, FaCopy, FaDownload, FaLink, FaSyncAlt, FaTrashAlt } from 'react-icons/fa';
import Logo from './Logo';
import { UserData } from '@/types';
import { downloadBytes } from '@/utils/download';
import { getThemeSettingsServerSnapshot, getThemeSettingsSnapshot, subscribeThemeSettings } from '@/utils/themes';
import { useToday } from '@/utils/useToday';
import { readWallpaperColours } from '@/utils/wallpaperColours';
import {
  createLink,
  getSendStatus,
  getServerSendStatus,
  getWallpaperServerState,
  getWallpaperState,
  NotSavedError,
  removeLink,
  replaceLink,
  sendWallpaper,
  subscribeSendStatus,
  subscribeWallpaper,
  wallpaperAddress,
} from '@/utils/wallpaperLink';
import { packWallpaperData, wallpaperDataFrom } from '@/wallpaper/data';
import { Target } from '@/wallpaper/layout';
import { MAX_ZOOM, MIN_ZOOM, pictureRequest, Position, POSITIONS, sizeProblem, targetFor, WallpaperOptions, zoomFor } from '@/wallpaper/options';
import { drawWallpaper } from '@/wallpaper/picture';

/** Screens in pixels, as the device counts them: the picture has to match exactly or the device scales it. */
const SCREENS = [
  { id: 'iphone', label: 'iPhone', width: 1179, height: 2556 },
  { id: 'iphone-max', label: 'iPhone Pro Max', width: 1320, height: 2868 },
  { id: 'android', label: 'Android phone', width: 1080, height: 2400 },
  { id: 'ipad', label: 'iPad', width: 1640, height: 2360 },
  { id: 'macbook-air', label: 'MacBook Air 13″', width: 2560, height: 1664 },
  { id: 'macbook-pro', label: 'MacBook Pro 14″', width: 3024, height: 1964 },
  { id: 'hd', label: 'Full HD monitor', width: 1920, height: 1080 },
  { id: '4k', label: '4K monitor', width: 3840, height: 2160 },
] as const;

const POSITION_NAMES: Record<Position, string> = {
  'top-left': 'Top left', top: 'Top', 'top-right': 'Top right',
  left: 'Left', center: 'Centre', right: 'Right',
  'bottom-left': 'Bottom left', bottom: 'Bottom', 'bottom-right': 'Bottom right',
};

const SETTINGS_KEY = 'yliw-wallpaper-screen';

interface Settings {
  /** 'this', a preset's id, or 'custom'. */
  screen: string;
  customWidth: string;
  customHeight: string;
  target: Target;
  at: Position;
  zoom: number;
}

/** This device's screen in real pixels, if it is one a wallpaper can be made for. */
function thisScreen(): { width: number; height: number } | null {
  const ratio = window.devicePixelRatio || 1;
  const width = Math.round(window.screen.width * ratio);
  const height = Math.round(window.screen.height * ratio);
  return sizeProblem(width, height) ? null : { width, height };
}

function loadSettings(): Settings {
  const here = thisScreen();
  const fresh: Settings = (() => {
    const { width, height } = here ?? SCREENS[0];
    const target = targetFor(width, height);
    return { screen: here ? 'this' : SCREENS[0].id, customWidth: String(width), customHeight: String(height), target, at: 'center', zoom: zoomFor(target) };
  })();
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<Settings> | null;
    if (!saved) return fresh;
    const screen = saved.screen === 'custom' || (saved.screen === 'this' && here) || SCREENS.some(s => s.id === saved.screen) ? saved.screen! : fresh.screen;
    return {
      screen,
      customWidth: typeof saved.customWidth === 'string' ? saved.customWidth.slice(0, 5) : fresh.customWidth,
      customHeight: typeof saved.customHeight === 'string' ? saved.customHeight.slice(0, 5) : fresh.customHeight,
      target: saved.target === 'lock' || saved.target === 'desktop' ? saved.target : fresh.target,
      at: POSITIONS.includes(saved.at as Position) ? (saved.at as Position) : fresh.at,
      zoom: Number.isInteger(saved.zoom) && saved.zoom! >= MIN_ZOOM && saved.zoom! <= MAX_ZOOM ? saved.zoom! : fresh.zoom,
    };
  } catch {
    return fresh;
  }
}

function toDataUrl(png: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(binary)}`;
}

/** Whether a colour is dark, to pick a clock that shows on it. */
function isDark(hex: string): boolean {
  const value = parseInt(hex.slice(1), 16);
  return (0.2126 * (value >> 16) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255 < 0.5;
}

const cardClass = 'card bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5';
const headingClass = 'text-xs font-mono uppercase tracking-[0.18em] text-[var(--muted)] mb-4';
const buttonClass =
  'w-full px-4 py-2.5 rounded-md border border-[var(--line)] text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors flex items-center justify-center gap-2 disabled:opacity-60';
const fieldClass = 'w-full px-3 py-2 rounded-md border border-[var(--line)] bg-[var(--paper)] text-sm text-[var(--ink)]';

/**
 * Make a wallpaper from the calendar: choose the screen, where the chart sits
 * and how big it is, then download the picture or get an address a phone or
 * computer can fetch a fresh one from every day.
 */
export default function WallpaperStudio({ userData }: { userData: UserData }) {
  const router = useRouter();
  const today = useToday();
  const [settings, setSettings] = useState(loadSettings);
  const [here] = useState(thisScreen);

  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // Only a convenience: the choices are made again next time.
    }
  };

  const size = useMemo(() => {
    if (settings.screen === 'custom') return { width: Number(settings.customWidth), height: Number(settings.customHeight) };
    if (settings.screen === 'this' && here) return here;
    return SCREENS.find(s => s.id === settings.screen) ?? SCREENS[0];
  }, [settings.screen, settings.customWidth, settings.customHeight, here]);
  const problem = sizeProblem(size.width, size.height);

  /** A new screen starts from what suits it; the position is kept. */
  const chooseScreen = (screen: string) => {
    const next =
      screen === 'custom'
        ? { width: Number(settings.customWidth), height: Number(settings.customHeight) }
        : screen === 'this' && here
          ? here
          : SCREENS.find(s => s.id === screen) ?? SCREENS[0];
    const target = targetFor(next.width, next.height);
    change({ screen, target, zoom: zoomFor(target) });
  };

  const options: WallpaperOptions = useMemo(
    () => ({ width: size.width, height: size.height, target: settings.target, at: settings.at, zoom: settings.zoom }),
    [size, settings.target, settings.at, settings.zoom]
  );

  const theme = useSyncExternalStore(subscribeThemeSettings, getThemeSettingsSnapshot, getThemeSettingsServerSnapshot);
  const data = useMemo(() => {
    void theme; // the colours on the page follow it
    return wallpaperDataFrom(userData, readWallpaperColours());
  }, [userData, theme]);

  const png = useMemo(() => (problem ? null : drawWallpaper(data, pictureRequest(options), today)), [problem, data, options, today]);
  const preview = useMemo(() => (png ? toDataUrl(png) : null), [png]);

  /* ---- live address ------------------------------------------------------ */

  const { link } = useSyncExternalStore(subscribeWallpaper, getWallpaperState, getWallpaperServerState);
  const sendStatus = useSyncExternalStore(subscribeSendStatus, getSendStatus, getServerSendStatus);
  const [busy, setBusy] = useState(false);
  // A message is about the address it was shown under: changing the screen or the chart takes it away.
  const [note, setNote] = useState<{ text: string; about: WallpaperOptions } | null>(null);
  const message = note?.about === options ? note.text : null;
  const setMessage = (text: string | null) => setNote(text === null ? null : { text, about: options });

  const timeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);
  const address = link && !problem ? wallpaperAddress(window.location.origin, link.secret, options, timeZone) : null;
  const inStep = link?.sent === packWallpaperData(data);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (error) {
      if (error instanceof NotSavedError) {
        setMessage('This browser would not save the address, so none was made. Its storage may be full or turned off.');
      } else if (getSendStatus() !== 'refused') {
        setMessage('Could not reach the server. Check your connection: it will be sent when you are back online.');
      }
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    act(async () => {
      createLink();
      await sendWallpaper(data);
    });

  const renew = () => {
    if (!window.confirm('Make a new address? The old one stops working at once, and every shortcut that uses it will need the new one.')) return;
    void act(async () => {
      await replaceLink();
      await sendWallpaper(data);
    });
  };

  const stop = () => {
    if (!window.confirm('Delete your wallpaper from the server? The address stops working, and devices keep the last picture they fetched.')) return;
    void act(removeLink);
  };

  const copy = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setMessage('Address copied.');
    } catch {
      setMessage('Copy failed: select the address and copy it by hand.');
    }
  };

  const download = () => {
    if (png) downloadBytes(png, 'image/png', `life-in-weeks-${size.width}x${size.height}.png`);
  };

  const upright = size.height >= size.width;
  const ink = isDark(data.colours.paper) ? 'rgba(255,255,255,0.72)' : 'rgba(0,0,0,0.5)';

  return (
    <div className="min-h-screen bg-[var(--paper)] paper-grain">
      <div className="bg-[var(--surface)]/80 backdrop-blur border-b border-[var(--line)]">
        <div className="max-w-7xl mx-auto px-4 py-3.5 flex items-center gap-4">
          <Logo className="h-5 w-5" />
          <div className="h-5 w-px bg-[var(--line)]" />
          <button
            onClick={() => router.push('/calendar')}
            className="flex items-center gap-2 text-sm text-[var(--muted)] hover:text-[var(--ink)] transition-colors"
          >
            <FaArrowLeft className="w-3.5 h-3.5" />
            Calendar
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-4 sm:p-6">
        <div className="mb-6">
          <p className="text-xs font-mono uppercase tracking-[0.22em] text-[var(--accent)] mb-2">Wallpaper</p>
          <h1 className="font-display text-3xl text-[var(--ink)]">Your life in weeks, on your screen</h1>
          <p className="mt-2 text-sm text-[var(--muted)] max-w-2xl">
            One square for every week, in your colours, and nothing else: no name, no titles, no notes.
          </p>
        </div>

        <div className="grid lg:grid-cols-5 gap-6">
          {/* Preview */}
          <div className="lg:col-span-3 min-w-0">
            <div className={`${cardClass} flex flex-col items-center`}>
              {preview ? (
                <div
                  data-testid="wallpaper-preview"
                  className="relative overflow-hidden border border-[var(--line)] shadow-[var(--shadow-card)]"
                  style={{
                    aspectRatio: `${size.width} / ${size.height}`,
                    width: `min(100%, calc(68vh * ${size.width / size.height}))`,
                    borderRadius: upright ? '7% / 3.3%' : '1.2% / 1.9%',
                    containerType: 'inline-size',
                  }}
                >
                  {/* A picture made in the browser, as a data: URL: nothing for next/image to optimise. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={preview}
                    alt={`Preview of the wallpaper, ${size.width} by ${size.height} pixels, with the chart at the ${POSITION_NAMES[settings.at].toLowerCase()}.`}
                    className="absolute inset-0 w-full h-full"
                  />
                  {settings.target === 'lock' ? (
                    <div aria-hidden="true" className="absolute inset-0 pointer-events-none" style={{ color: ink }}>
                      <div className="absolute inset-x-0 text-center font-medium" style={{ top: '6.5%', fontSize: '4.6cqw' }}>
                        {today.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                      </div>
                      <div className="absolute inset-x-0 text-center font-semibold leading-none" style={{ top: '9.5%', fontSize: '24cqw' }}>
                        9:41
                      </div>
                      <div className="absolute rounded-full" style={{ left: '11%', bottom: '4.2%', width: '11cqw', height: '11cqw', background: ink }} />
                      <div className="absolute rounded-full" style={{ right: '11%', bottom: '4.2%', width: '11cqw', height: '11cqw', background: ink }} />
                    </div>
                  ) : (
                    <div aria-hidden="true" className="absolute inset-0 pointer-events-none">
                      <div className="absolute inset-x-0 top-0" style={{ height: '2.8%', background: ink }} />
                      <div className="absolute" style={{ left: '30%', right: '30%', bottom: '1%', height: '6.2%', borderRadius: '1.6cqw', background: ink }} />
                    </div>
                  )}
                </div>
              ) : (
                <p role="alert" className="py-16 text-sm text-[var(--accent)] text-center">
                  {problem ?? `That screen is too small to hold a calendar of ${userData.endAge} years. Try a larger size.`}
                </p>
              )}
              <p className="mt-4 text-xs text-[var(--muted)]/80 text-center max-w-md">
                {settings.target === 'lock'
                  ? 'The clock and buttons show roughly where a lock screen puts its own. They are not part of the picture.'
                  : 'The menu bar and Dock show roughly where a desktop puts its own. They are not part of the picture.'}
              </p>
            </div>
          </div>

          {/* Controls */}
          <div className="lg:col-span-2 space-y-5">
            <div className={cardClass}>
              <h2 className={headingClass}>Screen</h2>
              <label htmlFor="wallpaper-screen" className="sr-only">Screen</label>
              <select id="wallpaper-screen" value={settings.screen} onChange={e => chooseScreen(e.target.value)} className={fieldClass}>
                {here && <option value="this">This screen · {here.width} × {here.height}</option>}
                {SCREENS.map(s => (
                  <option key={s.id} value={s.id}>{s.label} · {s.width} × {s.height}</option>
                ))}
                <option value="custom">Another size…</option>
              </select>

              {settings.screen === 'custom' && (
                <div className="mt-3 flex items-center gap-2">
                  <label htmlFor="wallpaper-width" className="sr-only">Width in pixels</label>
                  <input
                    id="wallpaper-width" inputMode="numeric" value={settings.customWidth} maxLength={5}
                    onChange={e => change({ customWidth: e.target.value.replace(/\D/g, '') })} className={fieldClass}
                  />
                  <span className="text-[var(--muted)]">×</span>
                  <label htmlFor="wallpaper-height" className="sr-only">Height in pixels</label>
                  <input
                    id="wallpaper-height" inputMode="numeric" value={settings.customHeight} maxLength={5}
                    onChange={e => change({ customHeight: e.target.value.replace(/\D/g, '') })} className={fieldClass}
                  />
                </div>
              )}

              <fieldset className="mt-4">
                <legend className="text-sm text-[var(--ink)] mb-2">Leave room for</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-[var(--ink)]">
                  <label className="flex items-center gap-2">
                    <input type="radio" name="wallpaper-target" checked={settings.target === 'lock'} onChange={() => change({ target: 'lock' })} />
                    A lock screen’s clock
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="radio" name="wallpaper-target" checked={settings.target === 'desktop'} onChange={() => change({ target: 'desktop' })} />
                    A desktop’s menu bar and Dock
                  </label>
                </div>
              </fieldset>
              <p className="mt-3 text-xs text-[var(--muted)]/80">
                The picture is made at exactly this size. On a different screen the device stretches or crops it, and the chart moves.
              </p>
            </div>

            <div className={cardClass}>
              <h2 className={headingClass}>Chart</h2>
              <div className="flex items-start gap-5">
                <fieldset>
                  <legend className="text-sm text-[var(--ink)] mb-2">Position</legend>
                  <div className="grid grid-cols-3 gap-1 w-[6.5rem]">
                    {POSITIONS.map(position => (
                      <label
                        key={position}
                        title={POSITION_NAMES[position]}
                        className={`relative h-8 rounded-[5px] border cursor-pointer flex items-center justify-center transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)] ${
                          settings.at === position ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--line)] hover:border-[var(--accent)]'
                        }`}
                      >
                        <input
                          type="radio" name="wallpaper-position" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          checked={settings.at === position} onChange={() => change({ at: position })}
                        />
                        <span className="sr-only">{POSITION_NAMES[position]}</span>
                        <span aria-hidden="true" className={`w-2 h-2 rounded-[2px] ${settings.at === position ? 'bg-[var(--accent)]' : 'bg-[var(--line)]'}`} />
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="flex-1 min-w-0">
                  <label htmlFor="wallpaper-zoom" className="block text-sm text-[var(--ink)] mb-2">
                    Size <span className="text-[var(--muted)]">· {settings.zoom}%</span>
                  </label>
                  <input
                    id="wallpaper-zoom" type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={5} value={settings.zoom}
                    onChange={e => change({ zoom: Number(e.target.value) })} className="w-full accent-[var(--accent)]"
                  />
                  <p className="mt-2 text-xs text-[var(--muted)]/80">
                    100% is the largest chart that fits the free space. Below that, position decides where it sits.
                  </p>
                </div>
              </div>
            </div>

            <div className={cardClass}>
              <h2 className={headingClass}>Download</h2>
              <button onClick={download} disabled={!png} className={buttonClass}>
                <FaDownload className="w-3.5 h-3.5" />
                Download wallpaper
              </button>
              <p className="mt-3 text-xs text-[var(--muted)]/80">
                Made in your browser: nothing is sent anywhere. Set it as your wallpaper by hand. It shows today, and stays that way.
              </p>
            </div>

            <div className={cardClass}>
              <h2 className={headingClass}>Keep it up to date</h2>
              {!link ? (
                <>
                  <p className="text-sm text-[var(--ink)]">
                    A wallpaper address gives your phone or computer a fresh picture whenever it asks, so this week moves on by itself and new milestones appear.
                  </p>
                  <p className="mt-3 text-xs text-[var(--muted)]">
                    This is the one thing here that uses a server. It is sent your birth date, the length of your calendar, the dates and colours of your
                    milestones, and your theme colours. It is not sent your name, titles, quote or notes. The copy is encrypted in this browser before it
                    leaves, and only someone with the address can open it.
                  </p>
                  <button onClick={start} disabled={busy} className={`${buttonClass} mt-4`}>
                    <FaLink className="w-3.5 h-3.5" />
                    {busy ? 'Creating…' : 'Create my wallpaper address'}
                  </button>
                </>
              ) : (
                <>
                  {address ? (
                    <div className="space-y-2">
                      <label htmlFor="wallpaper-address" className="text-sm text-[var(--ink)]">
                        Address for this screen
                      </label>
                      <input id="wallpaper-address" readOnly value={address} onFocus={e => e.target.select()} className={`${fieldClass} font-mono text-xs text-[var(--muted)]`} />
                      <button onClick={copy} className={buttonClass}>
                        <FaCopy className="w-3.5 h-3.5" />
                        Copy address
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--muted)]">Choose a screen size above to see its address.</p>
                  )}

                  <p role="status" className="mt-3 text-xs text-[var(--muted)]">
                    {sendStatus === 'refused'
                      ? 'The server would not take changes to this address: it was made with a different key, perhaps in an older backup. Make a new address to carry on.'
                      : sendStatus === 'failed'
                      ? 'The server could not be reached. Your latest changes will be sent when it can be.'
                      : inStep
                        ? `Up to date${link.sentOn ? `: last sent ${new Date(link.sentOn).toLocaleDateString()}` : ''}. Changes to your calendar are sent by themselves.`
                        : 'Sending your calendar…'}
                  </p>
                  <p className="mt-2 text-xs text-[var(--muted)]/80">
                    Anyone with this address can see the picture, so keep it to yourself and do not share a shortcut that contains it. It holds your
                    position and size for this screen: change them above and the address changes with them. The week turns over at midnight in {timeZone}.
                  </p>

                  <p className="mt-4 text-xs text-[var(--muted)]/80">
                    Any app that can fetch a picture from an address and set it as the wallpaper will do. These are the usual ways; the names of
                    the steps change between versions.
                  </p>
                  <div className="mt-2 space-y-2 text-sm text-[var(--ink)]">
                    <details className="rounded-md border border-[var(--line)] px-3 py-2">
                      <summary className="cursor-pointer">iPhone or iPad</summary>
                      <ol className="mt-2 ml-4 list-decimal space-y-1 text-xs text-[var(--muted)]">
                        <li>Open this page on the iPhone, choose “This screen”, and copy the address.</li>
                        <li>In the Shortcuts app, make a new shortcut. Add “Get Contents of URL” and paste the address.</li>
                        <li>Add “Set Wallpaper Photo”, choose Lock Screen, and turn off “Show Preview”.</li>
                        <li>In the Automation tab, add a Time of Day automation that runs daily, set it to Run Immediately, and have it run your shortcut.</li>
                      </ol>
                    </details>
                    <details className="rounded-md border border-[var(--line)] px-3 py-2">
                      <summary className="cursor-pointer">Mac</summary>
                      <ol className="mt-2 ml-4 list-decimal space-y-1 text-xs text-[var(--muted)]">
                        <li>Open this page on the Mac, choose “This screen”, and copy the address.</li>
                        <li>In the Shortcuts app, make a new shortcut. Add “Get Contents of URL” and paste the address.</li>
                        <li>Add “Set Wallpaper” and leave it set to use the result of the step before.</li>
                        <li>In Automation (macOS 26 or later), add a Time of Day automation that runs daily and have it run your shortcut. It runs while the Mac is awake.</li>
                      </ol>
                    </details>
                    <details className="rounded-md border border-[var(--line)] px-3 py-2">
                      <summary className="cursor-pointer">Android</summary>
                      <ol className="mt-2 ml-4 list-decimal space-y-1 text-xs text-[var(--muted)]">
                        <li>Open this page on the phone, choose “This screen”, and copy the address.</li>
                        <li>Android has no built-in way to fetch a wallpaper, so this takes an automation app such as Tasker.</li>
                        <li>In Tasker, make a task with “HTTP Request”: method GET, the address as the URL, and a file to save the picture to.</li>
                        <li>Add “Set Wallpaper” with that file, then run the task from a profile that fires once a day.</li>
                      </ol>
                    </details>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button onClick={renew} disabled={busy} className={`${buttonClass} text-sm`}>
                      <FaSyncAlt className="w-3 h-3" />
                      New address
                    </button>
                    <button onClick={stop} disabled={busy} className={`${buttonClass} text-sm`}>
                      <FaTrashAlt className="w-3 h-3" />
                      Delete
                    </button>
                  </div>
                </>
              )}
              {message && (
                <p role="status" className="mt-3 text-xs text-[var(--accent)]">{message}</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
