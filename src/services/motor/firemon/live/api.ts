import { request } from '../../http';
export type Page<T> = {
  list: T[];
  pageIndex: number;
  pageSize: number;
  count: number;
};
export type Options = NonNullable<Parameters<typeof request>[1]>;
export function api<T>(path: string, options?: Options) {
  return request<T>('/netops/firemon' + path, options);
}
export async function all<T>(
  path: string,
  options: Options = {},
): Promise<T[]> {
  const rows: T[] = [];
  for (let pageIndex = 1; ; pageIndex++) {
    const page = await api<Page<T>>(path, {
      ...options,
      query: { ...options.query, pageIndex, pageSize: 200 },
    });
    if (
      !Array.isArray(page.list) ||
      page.pageIndex !== pageIndex ||
      (!page.list.length && rows.length < page.count)
    )
      throw new Error('Motor 返回了不完整的分页数据');
    rows.push(...page.list);
    if (rows.length >= page.count) return rows;
  }
}
