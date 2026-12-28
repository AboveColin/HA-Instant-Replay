// Records the page while the replay plays, and saves it as a video on the computer of the user.

const FORMATS = [
  ["video/mp4;codecs=avc1.640028", "mp4"],
  ["video/webm;codecs=vp9", "webm"],
  ["video/webm", "webm"],
];
const PLENTY_FOR_A_DASHBOARD = 12_000_000;

/** Browsers only allow this on https, and phones do not have it. */
export const canFilm = () => typeof navigator.mediaDevices?.getDisplayMedia === "function" && typeof MediaRecorder === "function";

export class Film {
  #recorder;
  #extension;
  #pieces = [];

  /** Asks the user which tab to record, with this one first. Throws when the user says no. */
  static async start() {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "browser", frameRate: 30 },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
    });
    return new Film(stream);
  }

  constructor(stream) {
    const [mimeType, extension] = FORMATS.find(([format]) => MediaRecorder.isTypeSupported(format));
    this.#extension = extension;
    this.#recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: PLENTY_FOR_A_DASHBOARD });
    this.#recorder.addEventListener("dataavailable", ({ data }) => this.#pieces.push(data));
    this.#recorder.start();
  }

  /** Stops, and lets the browser download the video. */
  async save(day) {
    const stopped = new Promise((done) => this.#recorder.addEventListener("stop", done, { once: true }));
    if (this.#recorder.state !== "inactive") {
      this.#recorder.stop();
      await stopped;
    }
    for (const track of this.#recorder.stream.getTracks()) track.stop();
    const address = URL.createObjectURL(new Blob(this.#pieces, { type: this.#recorder.mimeType }));
    Object.assign(document.createElement("a"), { href: address, download: `replay-${day}.${this.#extension}` }).click();
    setTimeout(() => URL.revokeObjectURL(address), 60_000);
  }
}
