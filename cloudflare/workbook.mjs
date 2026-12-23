import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', removeNSPrefix: true, htmlEntities: true,
  parseTagValue: false, trimValues: false, isArray: name => ['sheet', 'Relationship', 'row', 'c', 'si', 'r'].includes(name) });
const arr = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = value => typeof value === 'object' && value !== null ? String(value['#text'] ?? '') : String(value ?? '');
const richText = value => value?.r ? arr(value.r).map(run => text(run.t)).join('') : text(value?.t);
export const columnName = number => { let result = ''; for (; number; number = Math.floor((number - 1) / 26)) result = String.fromCharCode(65 + (number - 1) % 26) + result; return result; };
const columnIndex = address => [...address.match(/^[A-Z]+/)[0]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

export function unpack(raw) {
  try {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (bytes.length > 15 * 1024 * 1024) throw new Error('File Excel vượt giới hạn 15 MB.');
    // Inspect the central directory before allocating decompressed content.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    for (; end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50; end--);
    if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error('File ZIP không hợp lệ.');
    const count = view.getUint16(end + 10, true), names = new Set();
    if (count > 2500 || count === 0 || view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) throw new Error('File có quá nhiều thành phần hoặc không hỗ trợ ZIP nhiều phần.');
    let offset = view.getUint32(end + 16, true), total = 0;
    for (let i = 0; i < count; i++) {
      if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error('File ZIP bị hỏng.');
      const size = view.getUint32(offset + 24, true), length = view.getUint16(offset + 28, true);
      total += size;
      if (total > 32 * 1024 * 1024) throw new Error('File vượt giới hạn 32 MB sau giải nén của bản Cloudflare.');
      const name = strFromU8(bytes.subarray(offset + 46, offset + 46 + length));
      if (names.has(name) || name.includes('..') || name.startsWith('/') || /vbaproject/i.test(name)) throw new Error('File có thành phần trùng, đường dẫn không hợp lệ hoặc macro.');
      if (/\.xml$/.test(name) && size > 4 * 1024 * 1024) throw new Error('Một thành phần XML vượt giới hạn 4 MB.');
      names.add(name);
      offset += 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    }
    const parts = unzipSync(bytes);
    for (const name of ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml']) if (!parts[name]) throw new Error('Đây không phải file .xlsx hợp lệ.');
    return parts;
  } catch (error) { throw new Error(`Không đọc được Excel: ${error.message}`); }
}

function xml(parts, path) {
  if (!parts[path]) throw new Error(`Thiếu thành phần Excel: ${path}.`);
  const content = strFromU8(parts[path]);
  if (/<!DOCTYPE|<!ENTITY/i.test(content) || XMLValidator.validate(content) !== true) throw new Error('XML không hợp lệ hoặc chứa khai báo không được hỗ trợ.');
  return parser.parse(content);
}

export function sheetPaths(parts) {
  const relationships = xml(parts, 'xl/_rels/workbook.xml.rels').Relationships.Relationship;
  const targets = new Map(arr(relationships).filter(r => r['@Type']?.endsWith('/worksheet') && r['@TargetMode'] !== 'External').map(r => [r['@Id'], r['@Target']]));
  return arr(xml(parts, 'xl/workbook.xml').workbook.sheets.sheet).map(sheet => {
    const target = targets.get(sheet['@id']);
    if (!target) throw new Error('Sheet không có đường dẫn worksheet hợp lệ.');
    const segments = (target.startsWith('/') ? target.slice(1) : `xl/${target}`).split('/');
    const normalized = [];
    for (const segment of segments) { if (segment === '..') normalized.pop(); else if (segment && segment !== '.') normalized.push(segment); }
    const path = normalized.join('/');
    if (!path.startsWith('xl/') || !parts[path]) throw new Error('Đường dẫn worksheet không hợp lệ.');
    return { name: sheet['@name'], path };
  });
}

export function readSheets(parts) {
  const shared = parts['xl/sharedStrings.xml'] ? arr(xml(parts, 'xl/sharedStrings.xml').sst.si).map(richText) : [];
  return sheetPaths(parts).map(({name, path}) => {
    const cells = new Map(), formulas = new Set();
    let maxRow = 0, maxColumn = 0;
    const sheet = xml(parts, path).worksheet;
    const dimension = sheet.dimension?.['@ref']?.split(':').pop();
    if (/^[A-Z]+\d+$/.test(dimension || '')) { maxColumn = columnIndex(dimension); maxRow = Number(dimension.match(/\d+$/)[0]); }
    for (const row of arr(sheet.sheetData?.row)) {
      maxRow = Math.max(maxRow, Number(row['@r']) || 0);
      for (const cell of arr(row.c)) {
        const address = cell['@r'];
        if (!/^[A-Z]+[1-9]\d*$/.test(address || '')) throw new Error('Địa chỉ ô Excel không hợp lệ.');
        maxColumn = Math.max(maxColumn, columnIndex(address));
        maxRow = Math.max(maxRow, Number(address.match(/\d+$/)[0]));
        if ('f' in cell) formulas.add(address);
        const value = cell['@t'] === 's' ? shared[Number(text(cell.v))] : cell['@t'] === 'inlineStr' ? richText(cell.is) : text(cell.v);
        cells.set(address, value ?? '');
      }
    }
    return { name, path, maxRow, maxColumn, formulas, get: (row, col) => cells.get(`${columnName(col)}${row}`) || '' };
  });
}

const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const attribute = (attrs, name) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`))?.[1];

export function patchCells(raw, edits) {
  const parts = unpack(raw), paths = new Map(sheetPaths(parts).map(s => [s.name, s.path])), grouped = new Map();
  for (const [sheet, address, value] of edits) {
    const path = paths.get(sheet);
    if (!path || !/^[A-Z]+[1-9]\d*$/.test(address)) throw new Error('Ô cần sửa không hợp lệ.');
    if (!grouped.has(path)) grouped.set(path, new Map());
    grouped.get(path).set(address, value);
  }
  for (const [path, changes] of grouped) {
    let source = strFromU8(parts[path]);
    source = source.replace(/<((?:[\w.-]+:)?row)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g, (full, tag, attrs, inner = '') => {
      const rowNumber = attribute(attrs, 'r'), prefix = tag.includes(':') ? tag.split(':')[0] + ':' : '';
      const rowEdits = [...changes].filter(([address]) => address.match(/\d+$/)[0] === rowNumber);
      if (!rowEdits.length) return full;
      for (const [address, value] of rowEdits) {
        let found = false;
        const content = value ? `<${prefix}is><${prefix}t xml:space="preserve">${escapeXml(value)}</${prefix}t></${prefix}is>` : '';
        inner = inner.replace(/<((?:[\w.-]+:)?c)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g, (cell, ctag, cattrs, children = '') => {
          if (attribute(cattrs, 'r') !== address) return cell;
          if (/<(?:[\w.-]+:)?f\b/.test(children)) throw new Error(`Không được thay công thức tại ${address}.`);
          found = true;
          cattrs = cattrs.replace(/\s+t\s*=\s*["'][^"']*["']/g, '');
          children = children.replace(/<(?:[\w.-]+:)?(?:v|is)\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?(?:v|is)>)/g, '');
          return `<${ctag}${cattrs}${value ? ' t="inlineStr"' : ''}>${content}${children}</${ctag}>`;
        });
        if (!found) {
          const newCell = `<${prefix}c r="${address}"${value ? ' t="inlineStr"' : ''}>${content}</${prefix}c>`;
          let inserted = false;
          inner = inner.replace(/<((?:[\w.-]+:)?c)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g, (cell, ctag, cattrs) => {
            if (!inserted && columnIndex(attribute(cattrs, 'r')) > columnIndex(address)) { inserted = true; return newCell + cell; }
            return cell;
          });
          if (!inserted) inner += newCell;
        }
        changes.delete(address);
      }
      return `<${tag}${attrs}>${inner}</${tag}>`;
    });
    if (changes.size) throw new Error('Không có hàng đích; không tự tạo giờ học mới.');
    parts[path] = strToU8(source);
  }
  // Unmodified OOXML parts retain exactly the same decompressed bytes.
  return zipSync(parts, { level: 6 });
}
