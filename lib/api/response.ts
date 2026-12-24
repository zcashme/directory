/** Build a JSON response, cached at the edge when `cacheSeconds` is set. */
export const jsonResponse = (
  body: Record<string, unknown>,
  status = 200,
  cacheSeconds = 0
): Response => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cacheSeconds) {
    headers["Cache-Control"] = `s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 2}`;
  }
  return new Response(JSON.stringify(body), { status, headers });
};
