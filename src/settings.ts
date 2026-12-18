import { visit } from "jsonc-parser";

// parse() reads the last value but modify() edits the first. Never guess
// which occurrence of a managed workspace setting to change or restore.
export function duplicateSetting(text: string, keys: string[]): string | undefined {
  const seen = new Set<string>();
  let duplicate: string | undefined;
  visit(text, {
    onObjectProperty(key, _offset, _length, _line, _column, path) {
      if (!keys.includes(key) || path().length !== 0) return;
      if (seen.has(key)) duplicate ??= key;
      seen.add(key);
    },
  }, { allowTrailingComma: true });
  return duplicate;
}
