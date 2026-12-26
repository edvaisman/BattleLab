/** JSON.parse validates the grammar but silently takes the last duplicate field.
 * Scan the validated tokens, including escaped keys, before trusting saved state. */
export function parseGameJson(source: string): unknown {
  const result: unknown = JSON.parse(source);
  if (hasDuplicateJsonObjectKey(source)) throw new SyntaxError('Duplicate field in game data.');
  return result;
}

/** Called after the native parser has checked JSON syntax. The same key
 * may occur in separate objects, including those nested in arrays. */
export function hasDuplicateJsonObjectKey(source: string): boolean {
  const stack: (Set<string> | null)[] = [];
  for (const match of source.matchAll(/"(?:\\[\s\S]|[^"\\])*"\s*:?|[{}[\]]/g)) {
    const token = match[0];
    if (token === '{' || token === '[') {
      if (stack.length >= 32) throw new SyntaxError('Game data is nested too deeply.');
      stack.push(token === '{' ? new Set() : null);
    } else if (token === '}' || token === ']') {
      stack.pop();
    } else if (token.endsWith(':')) {
      const keys = stack[stack.length - 1];
      const key = JSON.parse(token.slice(0, -1)) as string;
      if (!keys || keys.has(key)) return true;
      keys.add(key);
    }
  }
  return false;
}
