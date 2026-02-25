/**
 * Perform a JSON `GET` request and throw on non-2xx responses.
 *
 * @typeParam T - Expected JSON shape.
 * @param path - Absolute URL or path relative to the current origin.
 * @returns Parsed JSON body as type `T`.
 *
 * @throws Error when the HTTP status is non-2xx; includes status, status text, and a short body snippet.
 */
export async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Request failed ${res.status} ${res.statusText}: ${text}`);
  }
  return res.json() as Promise<T>;
}

