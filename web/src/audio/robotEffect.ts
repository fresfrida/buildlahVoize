// Ring modulation robot audio filter matching voice/src/offscreen/robot-effect.ts

export const ROBOT_RING_HZ = 50;
export const ROBOT_WET_MIX = 0.75;
export const ROBOT_DRY_MIX = 0.2;
export const ROBOT_DRIVE = 2.5;
const CURVE_POINTS = 1024;

function softClipCurve(drive: number): Float32Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(CURVE_POINTS * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const x = (i / (CURVE_POINTS - 1)) * 2 - 1;
    curve[i] = Math.tanh(drive * x) / Math.tanh(drive);
  }
  return curve;
}

export function connectRobotEffect(
  ctx: BaseAudioContext,
  input: AudioNode,
  output: AudioNode
): () => void {
  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.value = ROBOT_RING_HZ;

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
    try {
      carrier.stop();
    } catch {
      // Ignore if already stopped
    }
    for (const node of [carrier, ring, shaper, wet, dry]) {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    try {
      input.disconnect(ring);
      input.disconnect(dry);
    } catch {
      // Ignore
    }
  };
}
