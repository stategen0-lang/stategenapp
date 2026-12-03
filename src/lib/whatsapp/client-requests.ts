// One person, several requests.
//
// A client who wants a cabine in Samaya OR a shop in Zouk is two records in
// client_requests — one per request, the same name and phone on both — so each
// is matched on its own terms. Told apart by name and area alone, two of those
// looked identical ("Georges Azar — Kaslik" twice), and the bot had no way to
// say which it meant. These lines name each by what it asks for, with the
// #number to pick it by.
//
// Pure, for tests.

type Row = Record<string, unknown>

const fold = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
// "03 111 222", "+961 3 111 222" and "961 3111222" are one number.
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '').replace(/^00/, '').replace(/^961/, '').replace(/^0+/, '')

function requestType(row: Row): string {
  try {
    const n = JSON.parse(String(row.notes ?? '{}')) as { req?: { type?: unknown } }
    return typeof n?.req?.type === 'string' ? n.req.type : ''
  } catch { return '' }
}

/** "#193 · Rent · Apartment · Kaslik, Sarba · $450/mo" */
export function requestSummary(row: Row): string {
  const rent = /rent/i.test(String(row.payment_terms ?? ''))
  const budget = Number(row.budget_max) || 0
  const status = String(row.status ?? '')
  return [
    `#${row.id}`,
    rent ? 'Rent' : 'Buy',
    requestType(row) || null,
    (row['prefered-location'] as string) || 'no area set',
    budget ? `$${budget.toLocaleString('en-US')}${rent ? '/mo' : ''}` : null,
    /^(paused|inactive)$/i.test(status) ? 'paused' : null,
  ].filter(Boolean).join(' · ')
}

/**
 * Are these the same person's requests rather than different people who share
 * a name? The phone decides when every record has one — two Joe Khourys with
 * different numbers are two people. Only without phones does the name decide.
 */
export function samePerson(rows: Row[]): boolean {
  if (rows.length < 2) return false
  const phones = rows.map(r => digits(r['client phone']))
  if (phones.every(Boolean)) return new Set(phones).size === 1
  const names = new Set(rows.map(r => fold(r['Client Name'])))
  return names.size === 1 && !names.has('')
}

/**
 * The reply when a name finds several records. `label` and `visible` come from
 * the caller, which knows whose clients the agent may see.
 */
export function pickOneMessage(
  rows: Row[],
  typed: string,
  label: (r: Row) => string,
  visible: (r: Row) => boolean,
): string {
  const lines = rows.map(r => visible(r)
    ? `• ${requestSummary(r)}`
    : `• ${label(r)} (another agent's client) — ${(r['prefered-location'] as string) || 'no area set'}`)
  const pickable = rows.find(visible)
  const example = pickable ? `#${pickable.id}` : null
  if (samePerson(rows) && rows.every(visible)) {
    return `${label(rows[0])} has ${rows.length} requests:\n${lines.join('\n')}\n\nWhich one? Use its number${example ? `, e.g. ${example}` : ''}.`
  }
  return `${rows.length} clients match "${typed}":\n${lines.join('\n')}\n\nUse the number to pick one${example ? `, e.g. ${example}` : ''}, or add the area.`
}
