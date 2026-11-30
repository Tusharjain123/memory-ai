/**
 * Unnamed speakers are stored as placeholder people called
 * "<speaker label> · <conversation id>", so "Speaker 1" in two recordings
 * stays two people. The id is for storage only: anything shown to the user
 * goes through these helpers and reads "Speaker 1".
 */
const SEPARATOR = " · ";

export function displayPersonName(name: string, isPlaceholder: boolean | number): string;
export function displayPersonName(name: string | null, isPlaceholder: boolean | number): string | null;
export function displayPersonName(name: string | null, isPlaceholder: boolean | number): string | null {
  if (name == null || !isPlaceholder) return name;
  const cut = name.indexOf(SEPARATOR);
  return cut > 0 ? name.slice(0, cut) : name;
}

/** The same rule in SQL, for a joined `people` alias: `${displayNameSql("op")} owner_name`. */
export function displayNameSql(alias: string): string {
  const name = `${alias}.name`;
  const cut = `instr(${name}, '${SEPARATOR}')`;
  return `CASE WHEN ${alias}.is_placeholder=1 AND ${cut}>0 THEN substr(${name}, 1, ${cut}-1) ELSE ${name} END`;
}
