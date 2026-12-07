import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import readXlsxFile from 'read-excel-file/universal-single-thread';
import { describe, expect, it } from 'vitest';
import writeXlsxFile from 'write-excel-file/universal-single-thread';
import {
  analyzeTrafficBatch,
  TRAFFIC_FIXTURE_EXAMPLES,
  TRAFFIC_LIMITS,
  type TrafficDraftRow,
  trafficServiceInput,
  validateTrafficRow,
} from './fixtures/streamlined/traffic-batch';
import {
  buildTrafficResultWorkbook,
  buildTrafficTemplateWorkbook,
  importTrafficWorkbook,
  TRAFFIC_WORKBOOK_HEADERS,
} from '../src/services/motor/firemon/traffic-workbook';
import { inspectTrafficWorkbookArchive } from '../src/services/motor/firemon/traffic-workbook-guard';

const scope = { instanceId: 101, snapshotId: 7001, context: 'vsys1' };
const date = new Date('2026-12-07T08:00:00Z');
async function workbook(
  rows: Array<Array<string | number | boolean | null>>,
  header: string[] = [...TRAFFIC_WORKBOOK_HEADERS],
) {
  return new Uint8Array(
    await writeXlsxFile([
      { sheet: '访问需求', data: [header, ...rows] },
    ]).toArrayBuffer(),
  );
}
function alter(
  bytes: Uint8Array,
  name: string,
  transform: (xml: string) => string,
) {
  const entries = unzipSync(bytes);
  entries[name] = strToU8(transform(strFromU8(entries[name])));
  return zipSync(entries);
}
const baseValues = ['10.64.20.30', '10.64.30.30', 'TCP/8443', '精确新增'];

describe('one-sheet XLSX access request editing', () => {
  it('writes one four-column sheet with two requests and mixed protocols in one row', async () => {
    const template = await buildTrafficTemplateWorkbook();
    expect(template.bytes.slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
    expect(template.filename).toBe('Motor_访问需求_模板.xlsx');
    const archive = inspectTrafficWorkbookArchive(template.bytes);
    expect(archive.worksheetCount).toBe(1);
    const sheets = await readXlsxFile(template.bytes, { trim: false });
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
    expect(sheets[0].data[0]).toEqual([
      '源IP',
      '目的IP',
      '服务端口',
      '接口描述',
    ]);
    expect(sheets[0].data).toHaveLength(3);
    expect(sheets[0].data[1]).toEqual([
      '10.64.20.10',
      '10.64.30.10',
      'TCP/443',
      'Web 接口',
    ]);
    expect(sheets[0].data[2]).toEqual([
      '10.64.20.30\n10.64.20.50',
      '10.64.30.30',
      'TCP/443\nTCP/8443\nUDP/53\nUDP/123',
      null,
    ]);
    const preview = await importTrafficWorkbook(
      template.bytes,
      template.filename,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.canImport).toBe(true);
    expect(preview.rows).toHaveLength(2);
    expect(preview.entries.map((entry) => entry.excelRow)).toEqual([2, 3]);
    expect(validateTrafficRow(preview.rows[1]).normalized?.services).toEqual([
      'TCP/443',
      'TCP/8443',
      'UDP/53',
      'UDP/123',
    ]);
    expect(preview.rows[1].remark).toBe('');
  });
  it('keeps original Excel row numbers through blank rows and blocks the whole import on any error', async () => {
    const bytes = await workbook([
      baseValues,
      [null, null, null, null],
      ['10.64.20.9/24', '2001:db8::1', 'IP/443', '有错'],
    ]);
    const preview = await importTrafficWorkbook(bytes, '错误需求.xlsx');
    expect(preview.canImport).toBe(false);
    expect(preview.rows).toHaveLength(2);
    expect(preview.entries.map((entry) => entry.excelRow)).toEqual([2, 4]);
    expect(
      preview.errors.map((issue) => [issue.excelRow, issue.column, issue.code]),
    ).toEqual(
      expect.arrayContaining([
        [4, '源IP', 'cidr_host_bits'],
        [4, '目的IP', 'ipv6_unsupported'],
        [4, '服务端口', 'ip_with_ports'],
      ]),
    );
    expect(preview.warnings.join('')).toContain('第 3 行为空');
  });
  it('accepts numeric TCP ports but not booleans and requires the fixed header contract', async () => {
    const preview = await importTrafficWorkbook(
      await workbook([['10.64.20.30', '10.64.30.30', 443, '数字端口']]),
      '需求.xlsx',
    );
    expect(preview.canImport).toBe(true);
    expect(preview.rows[0].ports).toBe('443');
    const invalid = await importTrafficWorkbook(
      await workbook([['10.64.20.30', '10.64.30.30', true, '']]),
      '需求.xlsx',
    );
    expect(invalid.errors.map((issue) => issue.code)).toContain('cell_type');
    const wrong = await importTrafficWorkbook(
      await workbook([baseValues], ['源IP', '目的IP', '服务', '备注']),
      '需求.xlsx',
    );
    expect(wrong.errors[0]).toEqual(
      expect.objectContaining({ excelRow: 1, column: 'C', code: 'header' }),
    );
  });
  it('round-trips complete addresses, mixed protocols and descriptions in one editable sheet', async () => {
    const row: TrafficDraftRow = {
      id: 'many-values',
      source: '10.64.20.10\n10.64.20.30\n10.64.20.50\n10.64.20.70\n10.64.20.90',
      destination: '10.64.30.10,10.64.30.30',
      protocol: 'udp',
      ports: '53,123,TCP/53,TCP/443,TCP/8000-8010',
      remark: '原文\n多行；=仅为文本',
    };
    const rows = [row, { ...TRAFFIC_FIXTURE_EXAMPLES[2].row, remark: '' }];
    const before = structuredClone(rows);
    const analysis = analyzeTrafficBatch(rows, scope);
    const artifact = await buildTrafficResultWorkbook({
      rows,
      scope,
      analysis,
      exportedAt: date,
    });
    expect(artifact.filename).toBe('Motor_访问需求_20261207160000_UTC8.xlsx');
    const sheets = await readXlsxFile(artifact.bytes, { trim: false });
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
    expect(sheets[0].data).toHaveLength(rows.length + 1);
    expect(sheets[0].data[1]).toEqual([
      row.source,
      row.destination,
      'UDP/53\nUDP/123\nTCP/53\nTCP/443\nTCP/8000-8010',
      row.remark,
    ]);
    expect(sheets[0].data[2][3]).toBeNull();
    const imported = await importTrafficWorkbook(
      artifact.bytes,
      artifact.filename,
    );
    expect(imported.canImport).toBe(true);
    expect(imported.rows).toHaveLength(rows.length);
    expect(imported.rows[0].source).toBe(row.source);
    expect(imported.rows[0].destination).toBe(row.destination);
    expect(imported.rows[0].remark).toBe(row.remark);
    expect(validateTrafficRow(imported.rows[0]).normalized).toEqual(
      validateTrafficRow(row).normalized,
    );
    expect(rows).toEqual(before);
  });
  it('exports unfinished drafts without fabricating a query result', async () => {
    const rows = [
      {
        ...TRAFFIC_FIXTURE_EXAMPLES[0].row,
        destination: '',
        ports: 'TCP/443\nUDP/',
        remark: '=HYPERLINK("https://example.invalid")',
      },
    ];
    const artifact = await buildTrafficResultWorkbook({
      rows,
      scope,
      exportedAt: date,
    });
    const sheets = await readXlsxFile(artifact.bytes, { trim: false });
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
    expect(sheets[0].data[1]).toEqual([
      rows[0].source,
      null,
      'TCP/443\nUDP/',
      rows[0].remark,
    ]);
    const xml = Object.entries(unzipSync(artifact.bytes))
      .filter(([name]) => name.endsWith('.xml'))
      .map(([, bytes]) => strFromU8(bytes))
      .join('');
    expect(xml).not.toMatch(/<f[\s>]/u);
    const preview = await importTrafficWorkbook(
      artifact.bytes,
      artifact.filename,
    );
    expect(preview.canImport).toBe(false);
    expect(preview.rows[0].ports).toBe('TCP/443\nUDP/');
    expect(preview.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(['required', 'invalid_service']),
    );
  });
  it('exports current complete input independently of stale or filtered analysis', async () => {
    const original = [TRAFFIC_FIXTURE_EXAMPLES[1].row];
    const stale = analyzeTrafficBatch(original, scope);
    stale.rows[0].status = 'existing';
    const rows = [
      { ...original[0], ports: '443' },
      { ...TRAFFIC_FIXTURE_EXAMPLES[2].row, remark: '' },
    ];
    const output = await buildTrafficResultWorkbook({
      rows,
      scope: { instanceId: null, snapshotId: null },
      analysis: stale,
      exportedAt: date,
    });
    const sheets = await readXlsxFile(output.bytes, { trim: false });
    expect(sheets.map((sheet) => sheet.sheet)).toEqual(['访问需求']);
    expect(sheets[0].data.slice(1)).toEqual(
      rows.map((row) => [
        row.source,
        row.destination,
        trafficServiceInput(row),
        row.remark || null,
      ]),
    );
  });
  it('enforces row/file limits without altering the caller draft', async () => {
    const bytes = await workbook(
      Array.from({ length: 101 }, () => [...baseValues]),
    );
    const preview = await importTrafficWorkbook(bytes, '过多需求.xlsx');
    expect(preview.canImport).toBe(false);
    expect(preview.errors).toContainEqual(
      expect.objectContaining({ excelRow: 102, code: 'row_limit' }),
    );
    const tooLarge = await importTrafficWorkbook(
      new Uint8Array(5 * 1024 * 1024 + 1),
      '过大.xlsx',
    );
    expect(tooLarge.errors[0].code).toBe('file_size');
    const rows = Array.from({ length: 101 }, (_, index) => ({
      ...TRAFFIC_FIXTURE_EXAMPLES[0].row,
      id: `limit-${index}`,
    }));
    const before = structuredClone(rows);
    await expect(buildTrafficResultWorkbook({ rows })).rejects.toMatchObject({
      code: 'row_limit',
    });
    expect(rows).toEqual(before);
    await expect(
      buildTrafficResultWorkbook({
        rows: [
          { ...rows[0], remark: 'x'.repeat(TRAFFIC_LIMITS.cellCharacters + 1) },
        ],
      }),
    ).rejects.toMatchObject({ code: 'cell_length' });
  });

  it.each(['接口描述', '备注'])(
    'accepts the optional description header %s without changing its text',
    async (header) => {
      const description = '接口用途\n保留原始说明';
      const preview = await importTrafficWorkbook(
        await workbook(
          [[...baseValues.slice(0, 3), description]],
          ['源IP', '目的IP', '服务端口', header],
        ),
        '需求.xlsx',
      );
      expect(preview.canImport).toBe(true);
      expect(preview.rows[0].remark).toBe(description);
    },
  );

  it('accepts three-column requests and refuses unknown metadata columns', async () => {
    const preview = await importTrafficWorkbook(
      await workbook([baseValues.slice(0, 3)], ['源IP', '目的IP', '服务端口']),
      '需求.xlsx',
    );
    expect(preview.canImport).toBe(true);
    expect(preview.rows[0].remark).toBe('');
    const invalid = await importTrafficWorkbook(
      await workbook([baseValues], ['源IP', '目的IP', '服务端口', '未知字段']),
      '需求.xlsx',
    );
    expect(invalid.errors[0]).toMatchObject({
      excelRow: 1,
      column: 'D',
      code: 'header',
    });
    const extra = await importTrafficWorkbook(
      await workbook(
        [[...baseValues, '不能被忽略']],
        [...TRAFFIC_WORKBOOK_HEADERS, '其他'],
      ),
      '需求.xlsx',
    );
    expect(extra.errors[0].code).toBe('extra_columns');
  });

  it('keeps IP alone distinct and refuses an imported mix with TCP or UDP', async () => {
    const accepted = await importTrafficWorkbook(
      await workbook([['10.64.20.30', '10.64.30.30', 'IP', '']]),
      '需求.xlsx',
    );
    expect(accepted.canImport).toBe(true);
    expect(accepted.rows[0]).toMatchObject({ protocol: 'ip', ports: '' });
    const refused = await importTrafficWorkbook(
      await workbook([
        ['10.64.20.30', '10.64.30.30', 'IP\nTCP/443\nUDP/53', ''],
      ]),
      '需求.xlsx',
    );
    expect(refused.canImport).toBe(false);
    expect(refused.rows[0].ports).toBe('IP\nTCP/443\nUDP/53');
    expect(refused.errors.map((error) => error.code)).toContain(
      'ip_with_ports',
    );
  });

  it('keeps a header-only workbook empty and reports that no request was supplied', async () => {
    const output = await buildTrafficResultWorkbook({
      rows: [],
      exportedAt: date,
    });
    const sheets = await readXlsxFile(output.bytes);
    expect(sheets[0].data).toEqual([[...TRAFFIC_WORKBOOK_HEADERS]]);
    const imported = await importTrafficWorkbook(output.bytes, output.filename);
    expect(imported.canImport).toBe(false);
    expect(imported.rows).toEqual([]);
    expect(imported.errors[0].code).toBe('empty');
  });
});

describe('workbook preflight rejects unsafe OOXML before reading values', () => {
  it.each(['需求.xls', '需求.xlsm', '需求.csv'])(
    'rejects unsupported extension %s',
    async (filename) => {
      const result = await importTrafficWorkbook(
        new Uint8Array([80, 75]),
        filename,
      );
      expect(result.errors[0].code).toBe('unsupported_file');
      expect(result.rows).toEqual([]);
    },
  );
  it('does not accept a CSV renamed to XLSX', async () => {
    const result = await importTrafficWorkbook(
      strToU8('源IP,目的IP,服务端口\n10.0.0.1,10.0.0.2,443'),
      '假工作簿.xlsx',
    );
    expect(result.canImport).toBe(false);
    expect(result.errors[0].code).toBe('invalid_zip');
  });
  it('rejects cached formulas at the original Excel row and column', async () => {
    const bytes = await workbook([baseValues]);
    const modified = alter(bytes, 'xl/worksheets/sheet1.xml', (xml) =>
      xml.replace(
        /<c\b[^>]*\br="C2"[^>]*>[\s\S]*?<\/c>/u,
        '<c r="C2"><f>443+1</f><v>444</v></c>',
      ),
    );
    const result = await importTrafficWorkbook(modified, '公式.xlsx');
    expect(result.errors[0]).toEqual(
      expect.objectContaining({
        excelRow: 2,
        column: 'C',
        code: 'formula_not_allowed',
      }),
    );
    expect(result.rows).toEqual([]);
  });
  it('rejects external relationships, even with encoded TargetMode', async () => {
    const bytes = await workbook([baseValues]);
    const modified = alter(bytes, 'xl/_rels/workbook.xml.rels', (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rIdExternal" Type="externalLink" Target="https://example.invalid/data.xlsx" TargetMode="Exter&#110;al"/></Relationships>',
      ),
    );
    const result = await importTrafficWorkbook(modified, '外部引用.xlsx');
    expect(result.errors[0].code).toBe('external_reference');
  });
  it.each([
    ['<dimension ref="A1:XFD1048576"/>', 'sheet_limit'],
    [
      '<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>',
      'merged_cells',
    ],
  ])('rejects expansive worksheet metadata %s', async (fragment, code) => {
    const bytes = await workbook([baseValues]);
    const modified = alter(bytes, 'xl/worksheets/sheet1.xml', (xml) =>
      xml.replace('</worksheet>', `${fragment}</worksheet>`),
    );
    const result = await importTrafficWorkbook(modified, '超范围.xlsx');
    expect(result.errors[0].code).toBe(code);
  });
  it('rejects excessive expansion and inconsistent ZIP metadata before the reader runs', async () => {
    const bytes = await workbook([baseValues]);
    const files = unzipSync(bytes);
    files['xl/large.xml'] = strToU8('A'.repeat(3 * 1024 * 1024));
    const result = await importTrafficWorkbook(zipSync(files), '压缩炸弹.xlsx');
    expect(result.errors[0].code).toBe('zip_expansion');
    const duplicate = new Uint8Array(bytes);
    const view = new DataView(duplicate.buffer);
    for (let offset = 0; offset < duplicate.length - 46; offset += 1) {
      if (view.getUint32(offset, true) === 0x02014b50) {
        view.setUint32(offset + 24, 1, true);
        break;
      }
    }
    const mismatch = await importTrafficWorkbook(duplicate, '声明错误.xlsx');
    expect(mismatch.errors[0].code).toBe('zip_size_mismatch');
  });
});
