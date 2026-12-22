// Light module: the /pro/apply route reads this in validateSearch.

export function applyStepSearch(search: Record<string, unknown>): { step?: 1 | 2 | 3 } {
  const value = search.step;
  return value === 1 || value === "1"
    ? { step: 1 }
    : value === 2 || value === "2"
      ? { step: 2 }
      : value === 3 || value === "3"
        ? { step: 3 }
        : {};
}
