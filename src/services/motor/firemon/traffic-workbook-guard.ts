/** Bounded OOXML preflight, run before the spreadsheet parser sees any workbook. */
import { Inflate } from 'fflate';
import { TRAFFIC_LIMITS } from './traffic-batch-types';

export class TrafficWorkbookError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly excelRow = 0,
    public readonly column = '工作簿',
  ) {
    super(message);
    this.name = 'TrafficWorkbookError';
  }
}

type ZipEntry = {
  name: string;
  compressed: number;
  expanded: number;
  method: number;
  flags: number;
  crc: number;
  offset: number;
};
const decoder = new TextDecoder('utf-8', { fatal: true });
const crcTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}
function fail(code: string, message: string): never {
  throw new TrafficWorkbookError(code, message);
}

function zipDirectory(bytes: Uint8Array): ZipEntry[] {
  if (bytes.byteLength > TRAFFIC_LIMITS.fileBytes)
    fail('file_size', '文件超过 5 MB，请拆分后导入。');
  if (bytes.byteLength < 22)
    fail('invalid_zip', '文件不是有效的 XLSX 工作簿。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (
    let offset = bytes.length - 22;
    offset >= Math.max(0, bytes.length - 65557);
    offset -= 1
  ) {
    if (
      view.getUint32(offset, true) === 0x06054b50 &&
      offset + 22 + view.getUint16(offset + 20, true) === bytes.length
    ) {
      end = offset;
      break;
    }
  }
  if (end < 0) fail('invalid_zip', '找不到完整 XLSX 目录，文件可能已损坏。');
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  const start = view.getUint32(end + 16, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count ||
    count === 65535 ||
    size === 0xffffffff ||
    start === 0xffffffff
  )
    fail('zip_unsupported', '不支持分卷或 ZIP64 工作簿。');
  if (!count || count > TRAFFIC_LIMITS.workbookEntries || start + size !== end)
    fail('zip_limit', '工作簿目录数量或范围异常。');
  const result: ZipEntry[] = [];
  const names = new Set<string>();
  let offset = start;
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50)
      fail('invalid_zip', '工作簿目录不完整。');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const expanded = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extra = view.getUint16(offset + 30, true);
    const comment = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    if (offset + 46 + nameLength + extra + comment > end || !nameLength)
      fail('invalid_zip', '工作簿目录项越界。');
    const name = decoder.decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );
    if (
      names.has(name) ||
      name.startsWith('/') ||
      name.includes('\\') ||
      name.includes(':') ||
      name.includes(String.fromCharCode(0)) ||
      name.split('/').includes('..')
    )
      fail('zip_path', '工作簿包含重复或不安全的内部路径。');
    names.add(name);
    if (flags & 1 || ![0, 8].includes(method))
      fail('zip_unsupported', '不支持加密或特殊压缩格式的工作簿。');
    if (
      expanded === 0xffffffff ||
      compressed === 0xffffffff ||
      local === 0xffffffff ||
      expanded > TRAFFIC_LIMITS.workbookExpandedBytes ||
      expanded > Math.max(1024 * 1024, compressed * 200)
    )
      fail('zip_expansion', '工作簿展开大小或压缩比例超过安全限额。');
    total += expanded;
    if (total > TRAFFIC_LIMITS.workbookExpandedBytes)
      fail('zip_expansion', '工作簿总展开大小超过 20 MB。');
    if (
      /^xl\/(externalLinks|embeddings|activeX)\//iu.test(name) ||
      /vbaProject\.bin$/iu.test(name)
    )
      fail('external_or_macro', '不导入宏、嵌入对象或外部工作簿引用。');
    if (local + 30 > start || view.getUint32(local, true) !== 0x04034b50)
      fail('invalid_zip', '工作簿压缩数据位置异常。');
    const localNameLength = view.getUint16(local + 26, true);
    const localExtra = view.getUint16(local + 28, true);
    const dataOffset = local + 30 + localNameLength + localExtra;
    if (
      dataOffset + compressed > start ||
      view.getUint16(local + 6, true) !== flags ||
      view.getUint16(local + 8, true) !== method ||
      decoder.decode(
        bytes.subarray(local + 30, local + 30 + localNameLength),
      ) !== name
    )
      fail('invalid_zip', '工作簿目录与压缩数据不一致。');
    result.push({
      name,
      compressed,
      expanded,
      method,
      flags,
      crc: view.getUint32(offset + 16, true),
      offset: dataOffset,
    });
    offset += 46 + nameLength + extra + comment;
  }
  if (
    offset !== end ||
    !names.has('[Content_Types].xml') ||
    !names.has('xl/workbook.xml')
  )
    fail('invalid_xlsx', 'ZIP 内没有有效的 XLSX 工作簿结构。');
  return result;
}

/** Stream tiny compressed chunks; inflated data cannot silently exceed directory claims. */
function extract(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const compressed = bytes.subarray(
    entry.offset,
    entry.offset + entry.compressed,
  );
  let result: Uint8Array;
  if (entry.method === 0) {
    if (entry.compressed !== entry.expanded)
      fail('zip_size_mismatch', '工作簿压缩大小声明不一致。');
    result = compressed.slice();
  } else {
    const chunks: Uint8Array[] = [];
    let length = 0;
    const stream = new Inflate((chunk) => {
      length += chunk.length;
      if (
        length > entry.expanded ||
        length > TRAFFIC_LIMITS.workbookExpandedBytes
      )
        fail('zip_size_mismatch', '工作簿实际展开量超过声明，已停止读取。');
      chunks.push(chunk.slice());
    });
    for (let offset = 0; offset < compressed.length; offset += 1024)
      stream.push(
        compressed.subarray(offset, offset + 1024),
        offset + 1024 >= compressed.length,
      );
    if (length !== entry.expanded)
      fail('zip_size_mismatch', '工作簿实际展开大小与声明不一致。');
    result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
  }
  if (crc32(result) !== entry.crc)
    fail('zip_crc', '工作簿校验失败，文件可能已损坏。');
  return result;
}

function xmlValue(text: string): string {
  return text.replace(
    /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/giu,
    (_, value: string) => {
      if (value[0] === '#') {
        const number =
          value[1].toLowerCase() === 'x'
            ? Number.parseInt(value.slice(2), 16)
            : Number.parseInt(value.slice(1), 10);
        return number <= 0x10ffff ? String.fromCodePoint(number) : '';
      }
      return (
        (
          { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<
            string,
            string
          >
        )[value.toLowerCase()] ?? ''
      );
    },
  );
}
function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'iu',
  ).exec(tag);
  return match ? xmlValue(match[1] ?? match[2]) : undefined;
}
function cellReference(ref: string): {
  row: number;
  column: number;
  label: string;
} {
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d*)$/iu.exec(ref);
  if (!match) fail('cell_reference', '工作表包含非法单元格引用。');
  const row = Number(match[2]);
  const column = [...match[1].toUpperCase()].reduce(
    (value, letter) => value * 26 + letter.charCodeAt(0) - 64,
    0,
  );
  if (
    row > TRAFFIC_LIMITS.workbookRows ||
    column > TRAFFIC_LIMITS.workbookColumns
  )
    throw new TrafficWorkbookError(
      'sheet_limit',
      `工作表范围超过 ${TRAFFIC_LIMITS.workbookRows} 行 / ${TRAFFIC_LIMITS.workbookColumns} 列限额。`,
      row,
      match[1].toUpperCase(),
    );
  return { row, column, label: match[1].toUpperCase() };
}

function checkXml(name: string, xml: string): void {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/iu.test(xml))
    fail('xml_external_entity', '不支持含实体定义或外部样式的工作簿。');
  if (
    /<(?:[^\s<>/:]+:)?(?:externalReference|externalLink|definedName)(?:[\s/>])/iu.test(
      xml,
    )
  )
    fail('external_reference', '不导入外部引用或公式命名区域。');
  if (/\.rels$/iu.test(name)) {
    for (const match of xml.matchAll(
      /<(?:[^\s<>/:]+:)?Relationship\b[^>]*>/giu,
    )) {
      const mode = attribute(match[0], 'TargetMode');
      const target = attribute(match[0], 'Target') ?? '';
      if (
        (mode && mode.toLowerCase() !== 'internal') ||
        /^(?:[a-z][a-z\d+.-]*:|\\\\|\/\/)/iu.test(target)
      )
        fail('external_reference', '工作簿包含外部链接，请移除后重新导入。');
    }
  }
  for (const match of xml.matchAll(
    /<(?:[^\s<>/:]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[^\s<>/:]+:)?t\s*>/giu,
  )) {
    if (xmlValue(match[1]).length > TRAFFIC_LIMITS.cellCharacters)
      fail(
        'cell_length',
        `单元格文本超过 ${TRAFFIC_LIMITS.cellCharacters} 个字符。`,
      );
  }
  if (!/^xl\/worksheets\/[^/]+\.xml$/iu.test(name)) return;
  if (/<(?:[^\s<>/:]+:)?mergeCell(?:[\s/>])/iu.test(xml))
    fail('merged_cells', '需求表不支持合并单元格，请使用下载模板。');
  let rowCount = 0;
  for (const row of xml.matchAll(/<(?:[^\s<>/:]+:)?row\b[^>]*>/giu)) {
    rowCount += 1;
    const r = attribute(row[0], 'r');
    if (r) cellReference(`A${r}`);
  }
  if (rowCount > TRAFFIC_LIMITS.workbookRows)
    fail('sheet_limit', '工作表行数超过安全限额。');
  for (const range of xml.matchAll(/<(?:[^\s<>/:]+:)?dimension\b[^>]*>/giu)) {
    const ref = attribute(range[0], 'ref');
    if (ref) for (const endpoint of ref.split(':')) cellReference(endpoint);
  }
  const references = new Set<string>();
  const rowCells = new Map<number, number>();
  let count = 0;
  for (const cell of xml.matchAll(
    /<(?:[^\s<>/:]+:)?c\b[^>]*(?:\/>|>[\s\S]*?<\/(?:[^\s<>/:]+:)?c\s*>)/giu,
  )) {
    count += 1;
    if (count > 250000) fail('cell_limit', '工作表单元格数量超过安全限额。');
    const r = attribute(cell[0].slice(0, cell[0].indexOf('>') + 1), 'r');
    const position = r
      ? cellReference(r)
      : { row: 0, column: 0, label: '单元格' };
    if (r && references.has(r.toUpperCase()))
      throw new TrafficWorkbookError(
        'duplicate_cell',
        '存在重复单元格地址，请重新保存工作簿。',
        position.row,
        position.label,
      );
    if (r) references.add(r.toUpperCase());
    rowCells.set(position.row, (rowCells.get(position.row) ?? 0) + 1);
    if ((rowCells.get(position.row) ?? 0) > TRAFFIC_LIMITS.workbookColumns)
      throw new TrafficWorkbookError(
        'sheet_limit',
        '单行列数超过安全限额。',
        position.row,
      );
    if (/<(?:[^\s<>/:]+:)?f(?:[\s/>])/iu.test(cell[0]))
      throw new TrafficWorkbookError(
        'formula_not_allowed',
        '公式单元格不参与导入，请粘贴为纯值；公式不会被执行。',
        position.row,
        position.label,
      );
  }
  // Catch malformed/namespace formula nodes that are not enclosed in a standard cell.
  if (/<(?:[^\s<>/:]+:)?f(?:[\s/>])/iu.test(xml))
    fail('formula_not_allowed', '不导入公式，请先粘贴为纯值。');
}

export function inspectTrafficWorkbookArchive(bytes: Uint8Array): {
  entries: number;
  expandedBytes: number;
  worksheetCount: number;
} {
  const entries = zipDirectory(bytes);
  let worksheetCount = 0;
  for (const entry of entries) {
    const content = extract(bytes, entry);
    if (/\.(xml|rels)$/iu.test(entry.name))
      checkXml(entry.name, decoder.decode(content));
    if (/^xl\/worksheets\/[^/]+\.xml$/iu.test(entry.name)) worksheetCount += 1;
  }
  if (!worksheetCount || worksheetCount > 8)
    fail('sheet_count', '工作簿需包含 1–8 个普通工作表。');
  return {
    entries: entries.length,
    expandedBytes: entries.reduce((total, entry) => total + entry.expanded, 0),
    worksheetCount,
  };
}
