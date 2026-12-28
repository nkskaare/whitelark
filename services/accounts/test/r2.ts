// A bucket in memory: the calls the accounts Worker makes, no more. `fail`: the next calls of that name throw.
export function memoryR2() {
  const kept = new Map<string, Uint8Array>(),
    fail = new Set<'put' | 'delete'>();
  const may = (what: 'put' | 'delete') => {
    if (fail.has(what)) throw new Error('the bucket is away');
  };
  const r2 = {
    async put(name: string, bytes: Uint8Array) {
      may('put');
      kept.set(name, bytes.slice());
    },
    async get(name: string) {
      const bytes = kept.get(name);
      return bytes ? { body: new Response(bytes.slice()).body } : null;
    },
    async delete(names: string[]) {
      may('delete');
      for (const n of names) kept.delete(n);
    },
  };
  return { r2: r2 as unknown as R2Bucket, kept, fail };
}
