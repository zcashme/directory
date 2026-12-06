/**
 * Quote a value for a PostgREST `.or()` filter string, so characters such as
 * `,` `(` `)` and spaces are treated as part of the value instead of filter syntax.
 */
export function orQuote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
