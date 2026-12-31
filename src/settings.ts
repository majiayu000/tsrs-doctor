import { visit } from "jsonc-parser";

// parse() reads the last value but modify() edits the first. Never guess
// which occurrence of a managed workspace setting to change or restore.
export function duplicateSetting(text: string, keys: string[], parent?: string): string | undefined {
  const seen = new Set<string>();
  let duplicate: string | undefined;
  visit(text, {
    onObjectBegin(_offset, _length, _line, _column, path) {
      const scope = path();
      return scope.length === 0 || (parent !== undefined && scope.length === 1 && scope[0] === parent);
    },
    onArrayBegin() { return false; },
    // End callbacks must be present for jsonc-parser to resume sibling visits.
    onObjectEnd() {},
    onArrayEnd() {},
    onObjectProperty(key, _offset, _length, _line, _column, path) {
      if (!keys.includes(key)) return;
      const scope = path();
      if (parent === undefined ? scope.length !== 0 : scope.length !== 1 || scope[0] !== parent) return;
      if (seen.has(key)) duplicate ??= key;
      seen.add(key);
    },
  }, { allowTrailingComma: true });
  return duplicate;
}
