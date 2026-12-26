/**
 * A decoder or encoder script failed to load — a network/connection failure,
 * not a processing failure. Kept distinct so the UI can say what could not
 * load and suggest checking the connection instead of blaming the audio.
 */
export class ScriptLoadError extends Error {
  constructor(what: string) {
    super(`Could not load ${what} — check your connection and try again.`);
    this.name = "ScriptLoadError";
  }
}
