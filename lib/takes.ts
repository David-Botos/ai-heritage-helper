/**
 * Keeps a recording on the phone while it’s being made, a few seconds at a time, until it has been sent.
 * So a long talk survives a closed page, a flat battery or a bad connection. Nothing here leaves the phone.
 */
type Take = { id: string; name: string; type: string; at: number };
type Part = { take: string; data: ArrayBuffer };
const EXT: Record<string, string> = { "audio/mp4": "m4a", "audio/ogg": "ogg" };
export const takeFile = (name: string, type: string, parts: BlobPart[]) => new File(parts, `${name}.${EXT[type] ?? "webm"}`, { type });

const done = <R>(r: IDBRequest<R>) => new Promise<R>((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });
let opened: Promise<IDBDatabase> | null = null;
function open() {
  return opened ??= new Promise<IDBDatabase>((yes, no) => {
    const r = indexedDB.open("talk", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("takes", { keyPath: "id" }); r.result.createObjectStore("parts", { autoIncrement: true }).createIndex("take", "take"); };
    r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error);
  }).catch((e) => { opened = null; throw e; });
}
const store = async (name: "takes" | "parts", mode: IDBTransactionMode) => (await open()).transaction(name, mode).objectStore(name);

export async function startTake(take: Take) { await done((await store("takes", "readwrite")).put(take)); }
export async function keepPart(take: string, blob: Blob) { const data = await blob.arrayBuffer(); await done((await store("parts", "readwrite")).add({ take, data } satisfies Part)); }
export async function dropTake(id: string) {
  const parts = await store("parts", "readwrite");
  for (const key of await done(parts.index("take").getAllKeys(id))) parts.delete(key);
  await done((await store("takes", "readwrite")).delete(id));
}
/** Recordings that never got sent, oldest first. */
export async function leftTakes(): Promise<{ id: string; file: File }[]> {
  const takes: Take[] = await done((await store("takes", "readonly")).getAll()), found: { id: string; file: File }[] = [];
  for (const x of takes.sort((a, b) => a.at - b.at)) {
    const parts: Part[] = await done((await store("parts", "readonly")).index("take").getAll(x.id));
    if (parts.length) found.push({ id: x.id, file: takeFile(x.name, x.type, parts.map((p) => p.data)) }); else await dropTake(x.id);
  }
  return found;
}
