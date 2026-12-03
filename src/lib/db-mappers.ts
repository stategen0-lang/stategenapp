// Shared helpers to convert Supabase rows into the app's UI shapes.
// Used by the dashboard, properties, and clients pages so the mapping stays
// in one place.

// Type-only, and written as `import type` on purpose: it is erased at compile
// time, which is what lets `node --test` load this module directly. A plain
// import of the same three interfaces makes the test runner try to resolve the
// "@/" alias and fail.
import type { Property, Client, ClientReq } from '@/lib/data'

/**
 * The app spells it Apartment. It used to spell it the French way,
 * "Appartement", and every listing and client saved before that change still
 * holds the old word in its JSON blob.
 *
 * Matching compares the type as an exact string, so without this a client
 * wanting an Apartment would match none of the agency's existing apartments —
 * the whole inventory would go quiet the day the rename shipped. Migration 031
 * rewrites the stored rows; this makes the app right in the meantime, and stays
 * as the safety net for any row written by an older client or restored from an
 * older backup.
 */
export function propertyType(value: unknown): Property['type'] {
  const s = String(value ?? '').trim()
  if (!s) return 'Apartment'
  return /^appartements?$/i.test(s) ? 'Apartment' : (s as Property['type'])
}

export function dbRowToProperty(row: Record<string, unknown>, idx: number): Property {
  let extras: Record<string, unknown> = {}
  try { extras = JSON.parse(row.Amenities as string || '{}') } catch {}
  return {
    id: (row.id as number) ?? idx,
    createdAt: row.created_at as string | undefined,
    title: (row.Title as string) ?? '',
    type: propertyType(extras.type),
    // Normalise to the app's transaction enum so 'sale'/'rent' (e.g. imported
    // rows) are recognised, not just the exact 'For Sale'/'For Rent'.
    transaction: (/rent/i.test(String(extras.transaction ?? '')) ? 'For Rent' : 'For Sale') as Property['transaction'],
    price: (row.Price as number) ?? 0,
    rent: (extras.rent as number) ?? 0,
    district: (row.Neighborhood as string) ?? '',
    city: (row.Location as string) ?? '',
    size: (row.size as number) ?? 0,
    beds: (row.Bedrooms as number) ?? 0,
    baths: (row.bathrooms as number) ?? 0,
    garden: !!(extras.garden),
    balcony: !!(extras.balcony),
    view: (extras.view as string) ?? '',
    // 'active' is the column's default: listings the WhatsApp bot added before
    // it set a status. They are on the market like any other.
    status: (row.Status === 'active' ? 'Available' : row.Status as Property['status']) ?? 'Available',
    agentId: (extras.agentId as Property['agentId']) ?? 'a1',
    advancedPayment: extras.advancedPayment as import('@/lib/data').AdvancedPayment | undefined,
    notes: extras.notes as string | undefined,
    publicNotes: extras.publicNotes as string | undefined,
    aiDescription: extras.aiDescription as string | undefined,
    aiDescriptionAr: extras.aiDescriptionAr as string | undefined,
    parkings: extras.parkings as number | undefined,
    buildingAge: extras.buildingAge as number | undefined,
    masterBeds: extras.masterBeds as number | undefined,
    floor: extras.floor as Property['floor'] | undefined,
    needsRenovation: !!(extras.needsRenovation),
    terrace: !!(extras.terrace),
    amenities: Array.isArray(extras.amenities) ? (extras.amenities as string[]).filter(a => typeof a === 'string') : [],
    buildingFeatures: Array.isArray(extras.buildingFeatures) ? (extras.buildingFeatures as string[]).filter(a => typeof a === 'string') : [],
    furnishing: extras.furnishing as Property['furnishing'] | undefined,
    mapUrl: extras.mapUrl as string | undefined,
    video: extras.video as string | undefined,
    referredBy: extras.referredBy as string | undefined,
    // Private fields — mapped here so the owning agent/managers can see them;
    // callers that serve other agents or the public must strip them.
    ownerName: extras.ownerName as string | undefined,
    ownerContact: extras.ownerContact as string | undefined,
    documentPath: extras.documentPath as string | undefined,
    documentName: extras.documentName as string | undefined,
    marketingSentAt: extras.marketingSentAt as string | undefined,
    marketingSentBy: extras.marketingSentBy as string | undefined,
    photos: (() => { try { return JSON.parse(row.Photos as string || '[]') } catch { return [] } })(),
  }
}

/**
 * A client's status as one of the app's five. The WhatsApp bot used to write
 * its own words for the same states (Negotiating, Closed, Inactive), and the
 * status picker showed those clients as blank.
 */
export function clientStatus(value: unknown): Client['status'] {
  const s = String(value ?? '').trim().toLowerCase()
  if (s === 'viewing') return 'Viewing'
  if (s === 'negotiation' || s === 'negotiating') return 'Negotiation'
  if (s === 'signed' || s === 'closed') return 'Signed'
  if (s === 'paused' || s === 'inactive' || s === 'on hold') return 'Paused'
  return 'Searching'
}

export function dbRowToClient(row: Record<string, unknown>, idx: number): Client {
  let extras: Record<string, unknown> = {}
  try { extras = JSON.parse(row.notes as string || '{}') } catch {}
  const reqExtras = (extras.req as Record<string, unknown>) ?? {}
  // req.type must be a PROPERTY type (Apartment/Villa/…). Older imports wrongly
  // stored a transaction ("For Sale"/"For Rent") here, which then hard-excluded
  // every match on the type filter — so ignore anything that isn't a real type.
  const VALID_REQ_TYPES = new Set(['Apartment', 'Duplex', 'Studio', 'Villa', 'Chalet', 'Standalone', 'Building', 'Land', 'Shop', 'Office', 'Showroom', 'Restaurant', 'Garage', 'Warehouse'])
  // Read through the same spelling fix as a listing's, so a client asking for
  // an "Appartement" saved last month still matches today's apartments.
  const asked = reqExtras.type ? propertyType(reqExtras.type) : ''
  const reqType = VALID_REQ_TYPES.has(asked) ? (asked as ClientReq['type']) : ''
  const reqLocations = Array.isArray(reqExtras.locations)
    ? (reqExtras.locations as string[]).filter(l => typeof l === 'string' && l.trim())
    : []
  const req: ClientReq = {
    transaction: (row['payment_terms'] as ClientReq['transaction']) ?? '',
    type: reqType,
    // The column holds the display string; the array (for matching) lives in the
    // notes blob. Older rows have only the column — fall back to splitting it.
    location: (row['prefered-location'] as string) ?? '',
    locations: reqLocations.length
      ? reqLocations
      : ((row['prefered-location'] as string) || '').split(',').map(s => s.trim()).filter(Boolean),
    priceMin: (row['budget_min'] as number) ?? 0,
    priceMax: (row['budget_max'] as number) ?? 0,
    beds: (row['bedrooms'] as number) ?? 0,
    baths: (reqExtras.baths as number) ?? 0,
    size: (reqExtras.size as number) ?? 0,
    parkings: reqExtras.parkings as number | undefined,
    // These live in the notes blob and were previously not read back on edit.
    garden: !!reqExtras.garden,
    balcony: !!reqExtras.balcony,
    terrace: !!reqExtras.terrace,
    amenities: Array.isArray(reqExtras.amenities) ? (reqExtras.amenities as unknown[]).filter((a): a is string => typeof a === 'string') : [],
    buildingFeatures: Array.isArray(reqExtras.buildingFeatures) ? (reqExtras.buildingFeatures as unknown[]).filter((a): a is string => typeof a === 'string') : [],
    view: (reqExtras.view as string) ?? '',
    furnishing: reqExtras.furnishing as ClientReq['furnishing'],
    buildingAge: reqExtras.buildingAge as number | undefined,
    floor: reqExtras.floor as ClientReq['floor'],
    advancedPayment: reqExtras.advancedPayment as boolean | undefined,
    notes: (reqExtras.notes as string) ?? '',
  }
  return {
    id: (row.id as number) ?? idx,
    createdAt: row.created_at as string | undefined,
    name: (row['Client Name'] as string) ?? '',
    // Normalise casing/synonyms → the app's ClientType ('Buyer' | 'Renter'), so
    // imported or externally-written rows never break the UI's style lookup.
    type: (String(extras.type ?? '').toLowerCase().startsWith('rent') ? 'Renter' : 'Buyer') as Client['type'],
    email: (extras.email as string) ?? '',
    phone: (row['client phone'] as string) ?? '',
    budget: (row['budget_max'] as number) ?? 0,
    agentId: (extras.agentId as Client['agentId']) ?? 'a1',
    status: clientStatus(row['status']),
    pauseReason: clientStatus(row['status']) === 'Paused' && typeof extras.pauseReason === 'string' ? extras.pauseReason : undefined,
    req,
    leadScore: Number(row['lead_score'] ?? 0),
    agentRating: Number(row['agent_rating'] ?? 3),
    masked: row['masked'] === true,
    tags: Array.isArray(extras.tags) ? (extras.tags as string[]).filter(t => typeof t === 'string') : [],
    referredBy: extras.referredBy as string | undefined,
    referredByName: extras.referredByName as string | undefined,
    closing: (() => {
      const c = extras.closing as Record<string, unknown> | undefined
      if (!c) return undefined
      const docs = Array.isArray(c.documents) ? (c.documents as Record<string, unknown>[]) : []
      return {
        downPayment: typeof c.downPayment === 'number' ? c.downPayment : undefined,
        downPaymentWaived: c.downPaymentWaived === true,
        documents: docs
          .filter(d => typeof d.path === 'string' && typeof d.name === 'string')
          .map(d => ({
            label: (d.label as string) || 'Document',
            ...(typeof d.part === 'string' && d.part ? { part: d.part as string } : {}),
            path: d.path as string,
            name: d.name as string,
            uploadedAt: (d.uploadedAt as string) || '',
          })),
      }
    })(),
  }
}
