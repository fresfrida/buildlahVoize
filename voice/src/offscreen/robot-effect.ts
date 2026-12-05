// The Robot voice's machine sound: ring modulation (the classic "robot" effect) mixed with a
// little of the dry voice, then light distortion. Used by the offscreen player and, unchanged,
// by scripts/robot-effect-check.mjs to render a sample offline.

/** Carrier frequency of the ring modulator, in Hz. Around 30–60 Hz sounds metallic, not musical. */
export const ROBOT_RING_HZ = 50;
/** How much of the modulated (wet) and original (dry) voice is heard. */
export const ROBOT_WET_MIX = 0.75;
export const ROBOT_DRY_MIX = 0.2; // wet + dry stays under full scale (0.95)
/** Waveshaper drive: higher is harsher. Kept light so speech stays clear. */
export const ROBOT_DRIVE = 2.5;
/** Points in the waveshaper curve. */
const CURVE_POINTS = 1024;

/**
 * Connects input → [ring modulator → waveshaper → wet] + [dry] → output.
 * Returns a function that disconnects and stops everything it created.
 */
export function connectRobotEffect(ctx: BaseAudioContext, input: AudioNode, output: AudioNode): () => void {
  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.value = ROBOT_RING_HZ;

  // A gain whose gain is driven only by the oscillator multiplies the voice by the sine wave.
  const ring = ctx.createGain();
  ring.gain.value = 0;
  carrier.connect(ring.gain);

  const shaper = ctx.createWaveShaper();
  shaper.curve = softClipCurve(ROBOT_DRIVE);

  const wet = ctx.createGain();
  wet.gain.value = ROBOT_WET_MIX;
  const dry = ctx.createGain();
  dry.gain.value = ROBOT_DRY_MIX;

  input.connect(ring);
  ring.connect(shaper);
  shaper.connect(wet);
  wet.connect(output);
  input.connect(dry);
  dry.connect(output);
  carrier.start();

  return () => {
    carrier.stop();
    for (const node of [carrier, ring, shaper, wet, dry]) node.disconnect();
    input.disconnect(ring);
    input.disconnect(dry);
  };
}

function softClipCurve(drive: number): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const x = (i / (CURVE_POINTS - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
  }
  return curve;
}
