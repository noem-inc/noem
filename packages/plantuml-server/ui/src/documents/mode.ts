export interface ServerInfo {
  mode: 'server';
  root: string;
  /** Started with --read-only: the server refuses changes. */
  readOnly: boolean;
}

/**
 * Detects whether the UI is served by the noem-plantuml server. Relative URL,
 * so it also works when the app is deployed under a sub-path. Static hosts
 * answer 404 or an HTML fallback page; only a JSON `{ mode: 'server' }`
 * counts.
 */
export async function detectServer(
  timeoutMs = 1500,
): Promise<ServerInfo | null> {
  try {
    const response = await fetch('./api/health', {
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (
      !response.ok ||
      !response.headers.get('content-type')?.includes('application/json')
    ) {
      return null;
    }
    const body = (await response.json()) as Partial<ServerInfo>;
    return body.mode === 'server' && typeof body.root === 'string'
      ? {
          mode: 'server',
          root: body.root,
          readOnly: body.readOnly === true,
        }
      : null;
  } catch {
    return null;
  }
}
