// One WebGPU device for the app's compute (sun shadows, local wind model). Null where WebGPU is missing or fails;
// callers then use their CPU path. A lost device is requested again on next use.
let device: Promise<GPUDevice | null> | undefined;

export function gpuDevice(): Promise<GPUDevice | null> {
  device ??= (async () => {
    try {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) return null;
      const d = await adapter.requestDevice();
      d.lost.then(() => { device = undefined; });
      return d;
    } catch {
      return null;
    }
  })();
  return device;
}

// WebGPU flag values (fixed by the spec; TypeScript's DOM types have the interfaces but not these constants).
export const BUF = { MAP_READ: 0x1, COPY_SRC: 0x4, COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;
export const SHADER_COMPUTE = 0x4, MAP_READ = 0x1;
