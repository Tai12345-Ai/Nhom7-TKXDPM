/** Both an empty submission and a keyword submission start UC02 on page 1. */
export function catalogSearchParams(keyword: string) {
  return { mode: 'search', q: keyword.trim() || null };
}
