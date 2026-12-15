/**
 * When the app runs inside a Claude artifact, plain <a download> links are
 * blocked by the sandbox and the host offers a `downloads` capability instead.
 * On GitHub Pages or any normal site `window.claude` doesn't exist and this is a no-op.
 */
type SaveFn = (req: { filename: string; data: Blob }) => Promise<{ status: string }>;
interface HostDownloads {
  save: SaveFn;
}

let pending: Promise<HostDownloads | null> | null = null;

export function initHostDownloads() {
  const host = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (!host?.use || pending) return;
  pending = host.use('downloads').then((d) => (d ? (d as HostDownloads) : null)).catch(() => null);
}

export async function hostDownloads(timeoutMs = 2500): Promise<HostDownloads | null> {
  if (!pending) return null;
  return Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
}
