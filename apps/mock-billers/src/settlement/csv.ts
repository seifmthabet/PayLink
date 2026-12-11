export function toCsv(
  headers: readonly string[],
  rows: readonly (readonly unknown[])[],
): string {
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(row.map(csvValue).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function csvValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  switch (typeof value) {
    case 'string':
    case 'number':
    case 'bigint':
    case 'boolean':
      text = String(value);
      break;
    default:
      throw new TypeError('CSV cells must be primitive values');
  }
  if (/[,"\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}
