import { readSheet } from 'read-excel-file/universal-single-thread';
import writeXlsxFile, {
  type Row,
  type Sheet,
} from 'write-excel-file/universal-single-thread';
import {
  createTrafficDraftRow,
  TrafficBatchError,
  trafficServiceInput,
  validateTrafficRow,
} from './traffic-batch-input';
import {
  TRAFFIC_LIMITS,
  type TrafficBatchAnalysis,
  type TrafficDraftRow,
  type TrafficScope,
} from './traffic-batch-types';
import {
  inspectTrafficWorkbookArchive,
  TrafficWorkbookError,
} from './traffic-workbook-guard';

export const TRAFFIC_WORKBOOK_HEADERS = [
  '源IP',
  '目的IP',
  '服务端口',
  '接口描述',
] as const;
export const TRAFFIC_XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type TrafficWorkbookIssue = {
  excelRow: number;
  column: string;
  code: string;
  message: string;
};
export type TrafficWorkbookPreview = {
  filename: string;
  rows: TrafficDraftRow[];
  entries: Array<{ excelRow: number; row: TrafficDraftRow }>;
  errors: TrafficWorkbookIssue[];
  warnings: string[];
  canImport: boolean;
};
export type TrafficWorkbookArtifact = {
  bytes: Uint8Array<ArrayBuffer>;
  filename: string;
  mimeType: string;
};
const fieldLabels = {
  source: '源IP',
  destination: '目的IP',
  ports: '服务端口',
  protocol: '服务端口',
  remark: '接口描述',
  row: '整行',
} as const;

/** Parse to an isolated preview only. The caller explicitly appends/replaces after confirmation. */
export async function importTrafficWorkbook(
  input: ArrayBuffer | Uint8Array | Blob,
  filename = '访问需求.xlsx',
): Promise<TrafficWorkbookPreview> {
  const preview: TrafficWorkbookPreview = {
    filename,
    rows: [],
    entries: [],
    errors: [],
    warnings: [],
    canImport: false,
  };
  try {
    if (!/\.xlsx$/iu.test(filename))
      throw new TrafficWorkbookError(
        'unsupported_file',
        '仅支持真正的 .xlsx 文件，不支持 .xls、.xlsm 或改扩展名的 CSV。',
      );
    const size = input instanceof Blob ? input.size : input.byteLength;
    if (size > TRAFFIC_LIMITS.fileBytes)
      throw new TrafficWorkbookError(
        'file_size',
        '文件超过 5 MB，请拆分后导入。',
      );
    const bytes =
      input instanceof Blob
        ? new Uint8Array(await input.arrayBuffer())
        : input instanceof Uint8Array
          ? new Uint8Array(input)
          : new Uint8Array(input.slice(0));
    inspectTrafficWorkbookArchive(bytes);
    // v9 readSheet reads one named/indexed sheet; it never executes Excel formulas.
    const data = await readSheet(bytes, 1, {
      trim: false,
      parseNumber: (value) => value,
    });
    const header = data[0] ?? [];
    for (let index = 0; index < 3; index += 1) {
      const value = header[index];
      if (
        typeof value !== 'string' ||
        value.replace(/\s/gu, '') !== TRAFFIC_WORKBOOK_HEADERS[index]
      )
        preview.errors.push({
          excelRow: 1,
          column: String.fromCharCode(65 + index),
          code: 'header',
          message: `第 ${index + 1} 列表头必须为“${TRAFFIC_WORKBOOK_HEADERS[index]}”。`,
        });
    }
    const descriptionHeader = String(header[3] ?? '').trim();
    if (descriptionHeader && !['接口描述', '备注'].includes(descriptionHeader))
      preview.errors.push({
        excelRow: 1,
        column: 'D',
        code: 'header',
        message: '第四列请使用“接口描述”，也兼容旧表头“备注”；该列可以省略。',
      });
    if (header.slice(4).some((value) => value !== null && value !== ''))
      preview.errors.push({
        excelRow: 1,
        column: 'E',
        code: 'extra_columns',
        message: '模板只接受源IP、目的IP、服务端口和可选接口描述四列。',
      });
    if (preview.errors.length) return preview;
    const importId = createTrafficDraftRow().id;
    let combinations = 0;
    for (let index = 1; index < data.length; index += 1) {
      const values = data[index];
      const excelRow = index + 1;
      if (values.every((value) => value === null || value === '')) {
        preview.warnings.push(`第 ${excelRow} 行为空，预览中已跳过。`);
        continue;
      }
      if (preview.rows.length >= TRAFFIC_LIMITS.rows) {
        preview.errors.push({
          excelRow,
          column: '整行',
          code: 'row_limit',
          message: `每次最多导入 ${TRAFFIC_LIMITS.rows} 行，请拆分工作簿。`,
        });
        break;
      }
      if (values.slice(4).some((value) => value !== null && value !== ''))
        preview.errors.push({
          excelRow,
          column: 'E',
          code: 'extra_columns',
          message: '需求行存在模板之外的列，未静默丢弃。',
        });
      const cell = (position: number): string => {
        const value = values[position];
        if (value === null || value === undefined) return '';
        if (typeof value !== 'string') {
          preview.errors.push({
            excelRow,
            column: TRAFFIC_WORKBOOK_HEADERS[position],
            code: 'cell_type',
            message:
              '单元格必须为文本或普通整数端口，不能是日期、布尔值或错误值。',
          });
          return '';
        }
        return value;
      };
      const service = cell(2);
      const row: TrafficDraftRow = {
        id: `${importId}-${excelRow}`,
        source: cell(0),
        destination: cell(1),
        protocol: service.trim().toUpperCase() === 'IP' ? 'ip' : 'tcp',
        ports: service.trim().toUpperCase() === 'IP' ? '' : service,
        remark: cell(3),
      };
      const validation = validateTrafficRow(row);
      preview.rows.push(row);
      preview.entries.push({ excelRow, row });
      preview.errors.push(
        ...validation.errors.map((issue) => ({
          excelRow,
          column: fieldLabels[issue.field],
          code: issue.code,
          message: issue.token
            ? `${issue.token}：${issue.message}`
            : issue.message,
        })),
      );
      preview.warnings.push(
        ...validation.warnings.map(
          (warning) => `第 ${excelRow} 行：${warning}`,
        ),
      );
      combinations += validation.normalized?.combinationCount ?? 0;
    }
    if (!preview.rows.length && !preview.errors.length)
      preview.errors.push({
        excelRow: 2,
        column: '整行',
        code: 'empty',
        message: '工作簿没有需求行，请在表头下填写源IP、目的IP和服务端口。',
      });
    if (combinations > TRAFFIC_LIMITS.combinationsPerBatch)
      preview.errors.push({
        excelRow: 0,
        column: '工作簿',
        code: 'batch_combination_limit',
        message: `整批组合数 ${combinations} 超过 ${TRAFFIC_LIMITS.combinationsPerBatch}，请拆分导入。`,
      });
    preview.canImport = preview.rows.length > 0 && preview.errors.length === 0;
  } catch (error) {
    preview.rows = [];
    preview.entries = [];
    preview.errors.push(
      error instanceof TrafficWorkbookError
        ? {
            excelRow: error.excelRow,
            column: error.column,
            code: error.code,
            message: error.message,
          }
        : {
            excelRow: 0,
            column: '工作簿',
            code: 'unreadable',
            message: '工作簿无法读取或格式损坏，请重新保存为 XLSX 后导入。',
          },
    );
  }
  return preview;
}

function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}
function sheet(
  name: string,
  headers: string[],
  rows: unknown[][],
): Sheet<never> {
  if (
    rows.length + 1 > TRAFFIC_LIMITS.workbookRows ||
    headers.length > TRAFFIC_LIMITS.workbookColumns
  )
    throw new TrafficWorkbookError(
      'export_limit',
      '访问需求超出单表限额，请缩小批次；不会截断导出。',
    );
  const data: Row[] = [
    headers.map((value) => ({
      type: String,
      value,
      fontWeight: 'bold',
      backgroundColor: '#E6F4FF',
      textColor: '#0958D9',
      wrap: true,
    })),
    ...rows.map((row) =>
      row.map((value) => {
        const content = text(value);
        if (content.length > TRAFFIC_LIMITS.cellCharacters)
          throw new TrafficWorkbookError(
            'cell_length',
            '完整字段超过 Excel 单元格上限，请拆分需求；不会截断数据。',
          );
        // Explicit string type preserves raw input and prevents formula evaluation.
        return {
          type: String,
          value: content,
          format: '@',
          wrap: true,
          alignVertical: 'top',
        } as const;
      }),
    ),
  ];
  return {
    sheet: name,
    data,
    columns: headers.map((_, index) => ({ width: index < 2 ? 25 : 34 })),
    showGridLines: true,
  };
}
function dateStamp(date: Date): string {
  if (!Number.isFinite(date.getTime()))
    throw new TrafficWorkbookError('invalid_date', '导出时间无效。');
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace(/[-:T]/gu, '');
}
async function artifact(
  sheets: Sheet<never>[],
  filename: string,
): Promise<TrafficWorkbookArtifact> {
  const buffer = await writeXlsxFile(sheets).toArrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length > TRAFFIC_LIMITS.fileBytes)
    throw new TrafficWorkbookError(
      'export_size',
      '完整工作簿超过 5 MB，请拆分需求后重新导出。',
    );
  inspectTrafficWorkbookArchive(bytes);
  return { bytes, filename, mimeType: TRAFFIC_XLSX_MIME };
}
function inputSheet(rows: readonly TrafficDraftRow[]): Sheet<never> {
  return sheet(
    '访问需求',
    [...TRAFFIC_WORKBOOK_HEADERS],
    rows.map((row) => [
      row.source,
      row.destination,
      trafficServiceInput(row),
      row.remark,
    ]),
  );
}

/** A compact editing template: one sheet, two ordinary access requests. */
export async function buildTrafficTemplateWorkbook(): Promise<TrafficWorkbookArtifact> {
  const rows: TrafficDraftRow[] = [
    {
      id: 'template-https',
      source: '10.64.20.10',
      destination: '10.64.30.10',
      protocol: 'tcp',
      ports: '443',
      remark: 'Web 接口',
    },
    {
      id: 'template-mixed-services',
      source: '10.64.20.30\n10.64.20.50',
      destination: '10.64.30.30',
      protocol: 'tcp',
      ports: 'TCP/443\nTCP/8443\nUDP/53\nUDP/123',
      remark: '',
    },
  ];
  return artifact([inputSheet(rows)], 'Motor_访问需求_模板.xlsx');
}

/**
 * Compatibility entry point: export the complete editable request rows only.
 * Analysis and scope remain accepted for existing callers but never affect the
 * workbook, its rows, or its eligibility for export. Results stay in the UI.
 */
export async function buildTrafficResultWorkbook({
  rows,
  exportedAt = new Date(),
}: {
  rows: readonly TrafficDraftRow[];
  scope?: TrafficScope;
  analysis?: TrafficBatchAnalysis;
  exportedAt?: Date;
}): Promise<TrafficWorkbookArtifact> {
  if (rows.length > TRAFFIC_LIMITS.rows)
    throw new TrafficBatchError('row_limit', '导出需求超过 100 行，请拆分。');
  return artifact(
    [inputSheet(rows)],
    `Motor_访问需求_${dateStamp(exportedAt)}_UTC8.xlsx`,
  );
}
