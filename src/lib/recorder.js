/**
 * Records the film as a video: the picture, the words over it, and the sound.
 * (Better looking ones are made by tools/render-film.mjs, but not while you watch.)
 */

const TYPES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
const AWAY = 1e4;   // px

export function createRecorder(canvas, words, done) {
  const sheet = document.createElement('canvas');
  const ink = sheet.getContext('2d', { alpha: false });
  const type = window.MediaRecorder && sheet.captureStream && TYPES.find((t) => MediaRecorder.isTypeSupported(t));
  let media = null;

  /** Copy an element's text from the page: in the same place, broken into the same lines */
  function write(element) {
    let seen = 1;
    for (let e = element; e; e = e.parentElement) {
      const { opacity, visibility } = getComputedStyle(e);
      seen *= visibility === 'hidden' ? 0 : Number(opacity);
    }
    if (seen < 0.004) return;
    const style = getComputedStyle(element), scale = sheet.width / window.innerWidth;
    ink.setTransform(scale, 0, 0, scale, 0, 0);
    ink.globalAlpha = seen;
    ink.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const { fontBoundingBoxAscent: rise } = ink.measureText('x');
    const shadows = [...style.textShadow.matchAll(/(rgba?\([^)]*\)) (\S+)px (\S+)px (\S+)px/g)];
    const range = document.createRange(), text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
      const lines = [];
      for (const word of text.currentNode.data.matchAll(/\S+/g)) {
        range.setStart(text.currentNode, word.index);
        range.setEnd(text.currentNode, word.index + word[0].length);
        const { left, top } = range.getBoundingClientRect(), line = lines.at(-1);
        if (line && Math.abs(line.top - top) < 2) line.words += ` ${word[0]}`;
        else lines.push({ left, top, words: word[0] });
      }
      for (const { left, top, words } of lines) {
        // Each shadow by itself: the word that casts it is written far off the sheet
        for (const [, color, x, y, blur] of shadows) {
          ink.shadowColor = color;
          ink.shadowBlur = blur * scale;
          ink.shadowOffsetX = (Number(x) + AWAY) * scale;
          ink.shadowOffsetY = y * scale;
          ink.fillText(words, left - AWAY, top + rise);
        }
        ink.shadowColor = 'transparent';
        ink.fillStyle = style.color;
        ink.fillText(words, left, top + rise);
      }
    }
  }

  return {
    /** Not every browser can */
    isPossible: Boolean(type),
    get isRecording() { return Boolean(media) && media.state !== 'inactive'; },

    start(sound) {
      if (!type || this.isRecording) return false;
      sheet.width = canvas.width & ~1;    // some encoders want even numbers
      sheet.height = canvas.height & ~1;
      const stream = sheet.captureStream(60), parts = [];
      if (sound) stream.addTrack(sound);
      media = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 20e6 });
      media.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
      media.onstop = () => {
        stream.getVideoTracks().forEach((track) => track.stop());
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(parts, { type }));
        link.download = `inverted-earth.${type.slice(6, 10).replace(';', '')}`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        done();
      };
      media.start(1000);
      return true;
    },

    /** Call this as soon as a frame is drawn: soon after, the browser clears it away */
    take() {
      if (media?.state !== 'recording') return;
      // Should the window change its shape meanwhile, the picture keeps its own
      const scale = Math.min(sheet.width / canvas.width, sheet.height / canvas.height);
      const width = canvas.width * scale, height = canvas.height * scale;
      ink.setTransform(1, 0, 0, 1, 0, 0);
      ink.globalAlpha = 1;
      if (width < sheet.width - 2 || height < sheet.height - 2) ink.clearRect(0, 0, sheet.width, sheet.height);
      ink.drawImage(canvas, (sheet.width - width) / 2, (sheet.height - height) / 2, width, height);
      words.forEach(write);
    },

    pause(on) {
      if (on && media?.state === 'recording') media.pause();
      else if (!on && media?.state === 'paused') media.resume();
    },

    stop() { if (this.isRecording) media.stop(); },
  };
}
