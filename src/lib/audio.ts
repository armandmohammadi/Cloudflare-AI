import { fileToDataUrl } from "./api";

const TARGET_RATE = 16_000;
const MAX_SECONDS = 90;

function mixToMono(buffer: AudioBuffer): Float32Array {
  const length = buffer.length;
  const out = new Float32Array(length);
  const channels = buffer.numberOfChannels || 1;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) out[i] += data[i] / channels;
  }
  return out;
}

function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return bytes;
}

/** Decode any browser-readable audio and re-encode 16 kHz mono WAV for Whisper. */
export async function audioBlobToWavDataUrl(blob: Blob): Promise<string> {
  const ctx = new AudioContext({ sampleRate: TARGET_RATE });
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const mixed = mixToMono(decoded);
    const maxSamples = TARGET_RATE * MAX_SECONDS;
    const samples = mixed.subarray(0, Math.min(mixed.length, maxSamples));
    if (samples.length < TARGET_RATE / 10) {
      throw new Error("Audio is too short");
    }
    const wav = encodeWav(samples, TARGET_RATE);
    // Pass the Uint8Array itself — wav.buffer may be a larger shared ArrayBuffer.
    return fileToDataUrl(new Blob([wav], { type: "audio/wav" }));
  } finally {
    await ctx.close();
  }
}
