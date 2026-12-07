export const firstNameOf = (fullName?: string | null): string => {
  const name = (fullName ?? '').trim();
  return name ? name.split(/\s+/)[0] : '';
};

export const initialsOf = (fullName?: string | null): string => {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
};

export const chipNamesFor = (
  fullNames: (string | null | undefined)[],
): ((fullName?: string | null) => string) => {
  const counts = new Map<string, number>();
  for (const n of fullNames) {
    const f = firstNameOf(n).toLowerCase();
    if (f) counts.set(f, (counts.get(f) ?? 0) + 1);
  }
  return fullName => {
    const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
    const first = parts[0] ?? '';
    if ((counts.get(first.toLowerCase()) ?? 0) < 2 || parts.length < 2) {
      return first;
    }
    return `${first} ${parts[parts.length - 1].charAt(0).toUpperCase()}.`;
  };
};
