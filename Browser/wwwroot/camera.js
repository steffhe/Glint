// Lets Glint see through the camera while you talk. Pictures go to Gemini one by one, and only as you
// speak: one when you begin, one a second later, when the phone is steadier, and then every few seconds.
// Each takes about as much of the free limit as twenty seconds of speech.
const steady = 1000, apart = 4000;
const longest = 1024;  // Pixels. Enough to read a letter.
const problems = {
  NotAllowedError: 'Camera blocked. Allow it in your browser’s site settings.',
  NotFoundError: 'No camera found.',
  NotReadableError: 'Another app is using the camera.'
};

export class Camera {
  #video; #turn; #stream; #onPicture; #onEnd;
  #canvas = document.createElement('canvas');
  #facing = 'environment';
  #taken = -Infinity;
  #count = 0;  // Pictures since you began to speak.

  constructor(panel, { onPicture, onEnd }) {
    this.#video = panel.querySelector('video');
    this.#turn = panel.querySelector('.turn');
    this.#onPicture = onPicture;
    this.#onEnd = onEnd;
  }

  get on() { return Boolean(this.#stream); }

  // Resolves to what went wrong, if anything.
  async start() {
    this.stop();
    if (!navigator.mediaDevices?.getUserMedia) return 'This browser can’t share a camera.';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: this.#facing }, width: { ideal: 1280 }, height: { ideal: 960 } }
      });
      this.stop();
      this.#stream = stream;
      const [track] = stream.getVideoTracks();
      track.onended = () => {
        this.stop();
        this.#onEnd('The camera was disconnected.');
      };
      // Seeing yourself, you expect a mirror. Gemini gets the picture the right way round.
      this.#video.classList.toggle('mirror', track.getSettings().facingMode !== 'environment');
      this.#video.srcObject = stream;
      await this.#video.play();
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.#turn.hidden = devices.filter(({ kind }) => kind === 'videoinput').length < 2;
    } catch (error) {
      console.warn(error);
      this.stop();
      return problems[error.name] ?? 'The camera couldn’t start.';
    }
  }

  // Phones only let one camera be open at a time.
  turn() {
    this.#facing = this.#facing === 'user' ? 'environment' : 'user';
    return this.start();
  }

  stop() {
    for (const track of this.#stream?.getTracks() ?? []) { track.onended = null; track.stop(); }
    this.#stream = this.#video.srcObject = null;
    this.#taken = -Infinity;
    this.#count = 0;
  }

  // Call on every frame.
  step(speaking) {
    if (!speaking) this.#count = 0;
    else if (this.on && performance.now() - this.#taken >= (this.#count > 1 ? apart : steady)) this.take();
  }

  // Sends just what the page shows of the picture.
  async take() {
    const stream = this.#stream, { videoWidth: width, videoHeight: height, clientWidth, clientHeight } = this.#video;
    if (!stream || !width || !clientWidth || !clientHeight) return;
    this.#taken = performance.now();
    this.#count++;
    const shown = Math.min(width / clientWidth, height / clientHeight), across = clientWidth * shown, down = clientHeight * shown;
    const size = Math.min(1, longest / Math.max(across, down));
    this.#canvas.width = Math.round(across * size);
    this.#canvas.height = Math.round(down * size);
    this.#canvas.getContext('2d').drawImage(this.#video, (width - across) / 2, (height - down) / 2, across, down, 0, 0, this.#canvas.width, this.#canvas.height);
    const blob = await new Promise(resolve => this.#canvas.toBlob(resolve, 'image/jpeg', .8));
    const data = blob && await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => resolve();
      reader.readAsDataURL(blob);
    });
    // The camera may have been closed or turned meanwhile.
    if (data && stream === this.#stream) this.#onPicture(data);
  }
}
