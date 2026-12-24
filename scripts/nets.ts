/** Packs wildbg's networks for the browser: `node scripts/nets.ts`. Weights become 16-bit, input by input. */
import { readFileSync, writeFileSync } from 'node:fs';
import { FILE, LAYERS } from '../src/engine/net.ts';

type Field = [number: number, value: Uint8Array | number];

/** Just enough protocol buffers to find the weights in an ONNX file. */
function fields(bytes: Uint8Array): Field[] {
  const found: Field[] = [];
  let at = 0;
  const varint = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = bytes[at++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
  };
  while (at < bytes.length) {
    const tag = varint();
    const kind = tag % 8;
    if (kind === 0) found.push([tag >> 3, varint()]);
    else {
      const size = kind === 2 ? varint() : kind === 5 ? 4 : 8;
      found.push([tag >> 3, bytes.subarray(at, at + size)]);
      at += size;
    }
  }
  return found;
}
const parts = (bytes: Uint8Array, n: number) => fields(bytes).filter(([k]) => k === n).map(([, v]) => v as Uint8Array);

function half(x: number): number {
  const [bits] = new Uint32Array(new Float32Array([x]).buffer) as unknown as [number];
  const sign = (bits >>> 16) & 0x8000;
  const size = Math.abs(x);
  if (size >= 65504) throw new Error('Too big for 16 bits');
  if (size < 2 ** -14) return sign | Math.round(size * 2 ** 24);
  const exponent = Math.floor(Math.log2(size));
  return sign | (((exponent + 15) << 10) + Math.round((size / 2 ** exponent - 1) * 1024));
}

const out: number[] = [];
for (const [name, layers] of Object.entries(LAYERS)) {
  const graph = parts(readFileSync(`engine/neural-nets/${name}.onnx`), 7)[0]!;
  const tensors = new Map(
    parts(graph, 5).map((tensor) => {
      const raw = parts(tensor, 9)[0]!;
      return [new TextDecoder().decode(parts(tensor, 8)[0]), new Float32Array(new Uint8Array(raw).buffer)];
    }),
  );
  ['hidden1', 'hidden2', 'hidden3', 'output'].forEach((layer, i) => {
    const [inputs, outputs] = [layers[i]!, layers[i + 1]!];
    const weight = tensors.get(`base_model.${layer}.weight`)!;
    const bias = tensors.get(`base_model.${layer}.bias`)!;
    if (weight.length !== inputs * outputs || bias.length !== outputs) throw new Error(`${name} ${layer} has another shape`);
    for (let a = 0; a < inputs; a++) for (let b = 0; b < outputs; b++) out.push(half(weight[b * inputs + a]!));
    out.push(...[...bias].map(half));
  });
}
writeFileSync(`public/${FILE}`, new Uint8Array(new Uint16Array(out).buffer));
console.log(`${FILE}: ${out.length * 2} bytes`);
