import type {
  PermissionDomain,
  PermissionRecord,
} from '@/services/motor/permissions';

export interface PermissionTableParams {
  current?: number;
  pageSize?: number;
  domain?: PermissionDomain;
  keyword?: string;
}

/** The catalogue endpoint has no search API; these are local presentation filters. */
export function requestPermissionTable(
  params: PermissionTableParams,
  catalogue: PermissionRecord[],
) {
  const keyword = params.keyword?.trim().toLocaleLowerCase();
  const filtered = catalogue.filter(
    (item) =>
      (!params.domain || item.domain === params.domain) &&
      (!keyword ||
        `${item.name} ${item.key} ${item.description}`
          .toLocaleLowerCase()
          .includes(keyword)),
  );
  const current = Math.max(1, params.current ?? 1);
  const pageSize = Math.max(1, Math.min(200, params.pageSize ?? 20));
  return {
    data: filtered.slice((current - 1) * pageSize, current * pageSize),
    total: filtered.length,
    success: true,
  };
}
