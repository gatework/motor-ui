/** Same '*' prefix behavior as Casbin keyMatch. Colon parents are not grants. */
export function hasPermission(
  grants: string[] | undefined,
  key: string,
): boolean {
  return Boolean(
    grants?.some((grant) => {
      const wildcard = grant.indexOf('*');
      return wildcard < 0
        ? grant === key
        : key.startsWith(grant.slice(0, wildcard));
    }),
  );
}
