// The words the site's own code writes, in every language the site serves.

/** Every string the site's code uses, in the primary language. */
const primary = {
  skip: "Skip to content",
  menuOpen: "Open menu",
  menuClose: "Close menu",
  signIn: "Sign in",
  chooseSong: "Choose a song",
  dropHint: "or drop an MP3 or WAV here",
  replaceSong: "Replace song",
  trySample: "Try a sample",
  semitones: "Semitones",
  semitoneUnit: "semitone",
  semitonesUnit: "semitones",
  decreaseSemitone: "Lower pitch by one semitone",
  increaseSemitone: "Raise pitch by one semitone",
  cents: "Cents",
  format: "Export format",
  targetKey: "Target key",
  targetNone: "same as slider",
  mp3: "MP3",
  wav: "WAV",
  semitoneValue: "{n} semitones",
  addSong: "Add a song",
  changeKey: "Change the key",
  shifting: "Shifting the pitch…",
  cancel: "Cancel",
  progressLabel: "Pitch shift progress",
  originalKey: "Original key",
  shift: "Shift",
  newKey: "New key",
  play: "Play",
  pause: "Pause",
  seek: "Seek",
  abOriginal: "Original",
  abShifted: "Shifted",
  downloadWav: "Download WAV",
  downloadMp3: "Download MP3",
  startOver: "Start over",
  fileTooLarge: "This file is over {limit}. Trim it or pick a shorter song.",
  badFile: "That file could not be read as audio. Try an MP3 or WAV.",
  shiftFailed: "The pitch shift stopped before it finished. Try again, or a shorter file.",
  mp3ExportFailed: "MP3 export failed — the encoder could not load. Once you are back online, press Download MP3 here again; your shifted audio and settings are still saved.",
  localNote: "Processed on this device. The song is not uploaded.",
  waitCompare: "Free takes longer on this device. Pro finishes the same song sooner.",
  freeLabel: "Free, on this device",
  paidLabel: "Pro",
  unlimitedLabel: "the whole song",
  dismissWait: "Not now",
  offerTitle: "Need bigger files or better quality?",
  offerFree: "Free runs the whole song in your browser, up to 10 min / 40 MB",
  offerPro: "Pro handles files up to 60 min / 200 MB and exports MP3 320kbps or lossless WAV",
  offerBatch: "Studio adds batch shifts",
  offerButton: "Get Pro — $1 first month, then $4.99/month",
  offerTerms: "Full refund within 7 days of purchase, requested through the contact form. Cancel the subscription any time. After cancel, no further charges.",
  limitTitle: "That file is over the browser tool's 40 MB limit",
  limitFree: "up to 10 min / 40 MB",
  limitPaid: "up to 60 min / 200 MB",
  limitWorkaround: "Trim the file, or Pro handles files up to 60 min / 200 MB.",
  contactName: "Name",
  contactEmail: "Email",
  contactMessage: "Message",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactStored: "Message stored. We reply to the email you gave.",
  contactFailed: "The message was not stored. Try again in a moment.",
  monthly: "Monthly",
  yearly: "Yearly",
  perMonth: "/mo",
  billedYearly: "Billed {amount} yearly",
  thenPrice: "then {price}/mo",
  currentPlan: "Current plan",
  freeCta: "Start free",
  recommended: "Most picked",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

const translations: Record<string, Partial<UiStrings>> = {};

export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
