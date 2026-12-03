// Unit tests for the matching algorithm (src/lib/matching.ts).
// Run with:  npm test   (node --experimental-strip-types --test)
// No test framework needed — uses Node's built-in test runner.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  scoreBudget, scoreLocation, scoreLocationMulti, scoreBedrooms, scoreAmenities,
  propFeatures, computeScore, matchProperties, matchClients, explainMatch, nearMisses, MATCH_THRESHOLD, BUDGET_EXCLUDE, LOCATION_EXCLUDE,
} from './matching.ts'
import { loadAreas } from './lebanon/areas.ts'

// ── scoreLocationMulti: a client open to several areas ───────────────────────
test('scoreLocationMulti: best of the requested areas wins', () => {
  // Property in Achrafieh; client open to Jounieh (far) OR Achrafieh (exact).
  const s = scoreLocationMulti('Achrafieh, Beirut', { location: '', locations: ['Jounieh', 'Achrafieh'] })
  assert.equal(s, 100)
})
test('scoreLocationMulti: none matching excludes', () => {
  const s = scoreLocationMulti('Tripoli, North', { location: '', locations: ['Jounieh', 'Achrafieh'] })
  assert.equal(s, LOCATION_EXCLUDE)
})
test('scoreLocationMulti: no areas = no constraint', () => {
  assert.equal(scoreLocationMulti('Anywhere', { location: '', locations: [] }), 100)
})
test('scoreLocationMulti: falls back to the single location field', () => {
  assert.equal(scoreLocationMulti('Achrafieh, Beirut', { location: 'Achrafieh' }), 100)
})

// ── fixtures ────────────────────────────────────────────────────────────────
const prop = (o = {}) => ({
  type: 'Apartment', transaction: 'For Sale', price: 500000, rent: 0,
  district: 'Hamra', city: 'Beirut', beds: 3, baths: 2, size: 150,
  garden: false, balcony: false, view: '', status: 'Available', photos: [],
  ...o,
})

const client = (o = {}) => ({
  type: o.type,               // 'Buyer' | 'Renter' | undefined
  budget: o.budget ?? 0,
  req: {
    transaction: '', type: '', location: '', priceMin: 0, priceMax: 0,
    beds: 0, baths: 0, size: 0, garden: false, balcony: false, notes: '',
    ...(o.req || {}),
  },
})

// ── scoreBudget (single budget, symmetric: ±10→100, ±20→80, ±30→50, ±50→25, else exclude)
test('scoreBudget: no budget given → 100', () => {
  assert.equal(scoreBudget(500000, 0), 100)
})
test('scoreBudget: within ±10% → 100 (either direction)', () => {
  assert.equal(scoreBudget(500000, 500000), 100)
  assert.equal(scoreBudget(550000, 500000), 100) // +10%
  assert.equal(scoreBudget(450000, 500000), 100) // -10%
})
test('scoreBudget: ±20% → 75', () => {
  assert.equal(scoreBudget(600000, 500000), 75) // +20%
  assert.equal(scoreBudget(400000, 500000), 75) // -20%
})
test('scoreBudget: ±30% → 40', () => {
  assert.equal(scoreBudget(650000, 500000), 40) // +30%
  assert.equal(scoreBudget(350000, 500000), 40) // -30%
})
test('scoreBudget: beyond ±30% is not a match at all', () => {
  // Half as much again is not the same property. The band used to run to ±50%,
  // which had a $500,000 client alerted about $750,000 listings.
  assert.equal(scoreBudget(725000, 500000), BUDGET_EXCLUDE) // +45%
  assert.equal(scoreBudget(275000, 500000), BUDGET_EXCLUDE) // -45%
  assert.equal(scoreBudget(800000, 500000), BUDGET_EXCLUDE) // +60%
  assert.equal(scoreBudget(200000, 500000), BUDGET_EXCLUDE) // -60%
})

// ── scoreLocation ───────────────────────────────────────────────────────────
test('scoreLocation: no client location → 100', () => {
  assert.equal(scoreLocation('Hamra, Beirut', ''), 100)
})
test('scoreLocation: exact area requested → 100', () => {
  assert.equal(scoreLocation('Hamra, Beirut', 'Beirut'), 100)
  assert.equal(scoreLocation('Hamra, Beirut', 'Hamra'), 100)
})
test('scoreLocation: without the gazetteer, the zone table is all there is', () => {
  // These two run ABOVE the `await loadAreas()` below, so they exercise the
  // fallback deliberately — which can only ever answer 75 for two places it
  // believes share a zone. The distance-based versions of the same questions
  // are further down, where the gazetteer is loaded and passed in.
  // `null` switches the gazetteer off explicitly: the `await loadAreas()` at the
  // top of this file runs before any test body, so without it these would get
  // the distance-based answers (85 and excluded), not the fallback's 75.
  assert.equal(scoreLocation('Hamra, Beirut', 'Verdun', null), 75)
  assert.equal(scoreLocation('Dbayeh, Metn', 'Hamra', null), 75)
})
test('scoreLocation: far apart → LOCATION_EXCLUDE', () => {
  assert.equal(scoreLocation('Tripoli', 'Zahle'), LOCATION_EXCLUDE)
})
test('scoreLocation: unknown locations → LOCATION_EXCLUDE', () => {
  assert.equal(scoreLocation('Nowhereville', 'Atlantis'), LOCATION_EXCLUDE)
})

// ── scoreBedrooms ───────────────────────────────────────────────────────────
test('scoreBedrooms: no preference → 100', () => {
  assert.equal(scoreBedrooms(3, 0), 100)
})
test('scoreBedrooms: exact / off-by-1 / off-by-2 / off-by-3', () => {
  assert.equal(scoreBedrooms(3, 3), 100)
  assert.equal(scoreBedrooms(3, 4), 80)
  assert.equal(scoreBedrooms(3, 5), 40)
  assert.equal(scoreBedrooms(3, 6), 0)
})

// ── scoreAmenities ──────────────────────────────────────────────────────────
test('scoreAmenities: empty wishlist → 100', () => {
  assert.equal(scoreAmenities([], []), 100)
})
test('scoreAmenities: all / half / none matched', () => {
  assert.equal(scoreAmenities(['garden', 'balcony'], ['garden']), 100)
  assert.equal(scoreAmenities(['garden'], ['garden', 'balcony']), 50)
  assert.equal(scoreAmenities(['balcony'], ['garden']), 0)
})

// ── propFeatures ────────────────────────────────────────────────────────────
test('propFeatures: garden + balcony + view, excludes Street view', () => {
  assert.deepEqual(propFeatures(prop({ garden: true, balcony: true, view: 'Sea' })), ['garden', 'balcony', 'sea view'])
  assert.deepEqual(propFeatures(prop({ view: 'Street' })), [])
})

// ── computeScore (integration) ──────────────────────────────────────────────
test('computeScore: perfect match → 100', () => {
  const s = computeScore(
    prop({ price: 500000, garden: true }),
    client({ budget: 500000, req: { type: 'Apartment', location: 'Beirut', beds: 3, garden: true } }),
  )
  assert.equal(s.total, 100)
  assert.equal(s.budgetScore, 100)
  assert.equal(s.locationScore, 100)
})
test('computeScore: specified-but-mismatched property type → ineligible (hard filter)', () => {
  const s = computeScore(
    prop({ type: 'Apartment', price: 400000 }),
    client({ budget: 500000, req: { type: 'Shop', location: 'Beirut', priceMax: 500000, beds: 3 } }),
  )
  // Type is a hard filter now, not a number: a Shop is not a fraction of an
  // apartment, so there is nothing to score.
  assert.equal(s.eligible, false)
})
test('computeScore: no client type preference does not filter (eligible)', () => {
  const s = computeScore(
    prop({ type: 'Shop', price: 400000, district: 'Hamra', city: 'Beirut' }),
    client({ budget: 500000, req: { type: '', location: 'Beirut', priceMax: 500000, beds: 0 } }),
  )
  assert.equal(s.eligible, true)
})
test('computeScore: rental compares MONTHLY rent to the budget (not annualised)', () => {
  // Renter budget 2000 vs a 2000/mo rental → perfect. If it wrongly used
  // rent×12 (24,000) this would instead be excluded.
  const s = computeScore(
    prop({ transaction: 'For Rent', rent: 2000, price: 0, type: 'Apartment', district: 'Hamra', city: 'Beirut' }),
    client({ type: 'Renter', budget: 2000, req: { location: 'Beirut', beds: 0 } }),
  )
  assert.equal(s.budgetScore, 100)
  assert.equal(s.eligible, true)
})

// ── matchProperties / matchClients ──────────────────────────────────────────
test('matchProperties: drops sub-threshold + Sold, keeps strong matches', () => {
  const c = client({ budget: 500000, req: { location: 'Beirut', priceMax: 500000, beds: 3, type: 'Apartment' } })
  const props = [
    prop({ title: 'perfect', price: 400000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment' }),
    prop({ title: 'sold', price: 400000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment', status: 'Sold' }),
    prop({ title: 'weak', price: 900000, district: 'Tripoli', city: 'Tripoli', beds: 6, type: 'Villa' }),
  ]
  const res = matchProperties(c, props)
  assert.equal(res.length, 1)
  assert.equal(res[0].property.title, 'perfect')
  assert.ok(res[0].score.total >= MATCH_THRESHOLD)
})

test('matchProperties: ordered by descending score', () => {
  const c = client({ budget: 500000, req: { location: 'Beirut', priceMax: 500000, beds: 3, type: 'Apartment' } })
  const props = [
    prop({ title: 'good', price: 400000, district: 'Hamra', city: 'Beirut', beds: 4, type: 'Apartment' }),
    prop({ title: 'best', price: 400000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment' }),
  ]
  assert.deepEqual(matchProperties(c, props).map(r => r.property.title), ['best', 'good'])
})

// ── transaction (buy vs rent) hard filter ────────────────────────────────────
test('computeScore: a Buyer is excluded from a rental listing', () => {
  const s = computeScore(
    prop({ transaction: 'For Rent', rent: 1500, price: 0, type: 'Apartment', district: 'Hamra', city: 'Beirut' }),
    client({ type: 'Buyer', budget: 500000, req: { location: 'Beirut', priceMax: 500000, beds: 2 } }),
  )
  assert.equal(s.eligible, false)
})
test('computeScore: a Renter is excluded from a sale listing', () => {
  const s = computeScore(
    prop({ transaction: 'For Sale', price: 400000, type: 'Apartment', district: 'Hamra', city: 'Beirut' }),
    client({ type: 'Renter', budget: 30000, req: { location: 'Beirut', priceMax: 30000, beds: 2 } }),
  )
  assert.equal(s.eligible, false)
})
test('computeScore: explicit req.transaction drives the filter', () => {
  const s = computeScore(
    prop({ transaction: 'For Sale', price: 400000, type: 'Apartment', district: 'Hamra', city: 'Beirut' }),
    client({ budget: 500000, req: { transaction: 'For Rent', location: 'Beirut', priceMax: 500000, beds: 2 } }),
  )
  assert.equal(s.eligible, false)
})
test('matchProperties: a Buyer only sees sale listings', () => {
  const c = client({ type: 'Buyer', budget: 600000, req: { type: 'Apartment', location: 'Beirut', priceMin: 300000, priceMax: 600000, beds: 2 } })
  const props = [
    prop({ title: 'sale', transaction: 'For Sale', price: 500000, type: 'Apartment', district: 'Hamra', city: 'Beirut', beds: 2 }),
    prop({ title: 'rent', transaction: 'For Rent', rent: 1500, price: 0, type: 'Apartment', district: 'Hamra', city: 'Beirut', beds: 2 }),
  ]
  assert.deepEqual(matchProperties(c, props).map(r => r.property.title), ['sale'])
})

test('matchProperties: excludes far-away listings (location hard filter)', () => {
  const c = client({ budget: 500000, req: { location: 'Beirut', beds: 3, type: 'Apartment' } })
  const props = [
    prop({ title: 'near', price: 500000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment' }),
    prop({ title: 'far',  price: 500000, district: 'Tyre',  city: 'South',  beds: 3, type: 'Apartment' }),
  ]
  assert.deepEqual(matchProperties(c, props).map(r => r.property.title), ['near'])
})

test('matchProperties: excludes wrong-type and >±50%-off-budget listings', () => {
  const c = client({ budget: 600000, req: { type: 'Apartment', location: 'Beirut', priceMin: 400000, priceMax: 600000, beds: 3 } })
  const props = [
    prop({ title: 'right',        type: 'Apartment', price: 500000, district: 'Hamra', city: 'Beirut', beds: 3 }),
    prop({ title: 'wrong-type',   type: 'Shop',        price: 500000, district: 'Hamra', city: 'Beirut', beds: 3 }),
    prop({ title: 'too-pricey',   type: 'Apartment', price: 1000000, district: 'Hamra', city: 'Beirut', beds: 3 }),
  ]
  assert.deepEqual(matchProperties(c, props).map(r => r.property.title), ['right'])
})

test('matchClients: sorts best-first and honours the threshold', () => {
  const p = prop({ price: 400000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment' })
  const clients = [
    client({ budget: 500000, req: { location: 'Beirut', priceMax: 500000, beds: 3, type: 'Apartment' } }),
    client({ budget: 100000, req: { location: 'Tripoli', priceMax: 100000, beds: 1, type: 'Villa' } }),
  ]
  const res = matchClients(p, clients)
  assert.equal(res.length, 1)
  assert.ok(res[0].score.total >= MATCH_THRESHOLD)
})

test('propFeatures + wishlist: client must-haves match a listing\'s features', () => {
  const listing = prop({ price: 500000, amenities: ['Pool'], buildingFeatures: ['Elevator', 'Generator'], parkings: 1, terrace: true })
  const wantAll = client({ budget: 500000, req: { type: 'Apartment', location: 'Beirut', beds: 3, amenities: ['Pool'], buildingFeatures: ['Elevator'], parkings: 1, terrace: true } })
  assert.equal(computeScore(listing, wantAll).mustHaveScore, 100)
  // "Pool" (private) must not be satisfied by a shared pool.
  const shared = prop({ price: 500000, buildingFeatures: ['Shared Pool'] })
  const wantPool = client({ budget: 500000, req: { type: 'Apartment', location: 'Beirut', beds: 3, amenities: ['Pool'] } })
  assert.equal(computeScore(shared, wantPool).mustHaveScore, 0)
})

// ── Location scoring with the gazetteer ──────────────────────────────────────
// The tests above deliberately run WITHOUT it, covering the fallback for text
// no gazetteer can place. These load it, which is what production does.

const areas = await loadAreas()

test('scoreLocation: the same place, spelled two ways, is the same place', () => {
  // Each of these pairs used to score LOCATION_EXCLUDE — the match simply
  // never appeared, and nobody could tell it was missing.
  const pairs = [
    ['Hazmiyeh', 'Hazmieh'], ['Ashrafiyeh', 'Achrafieh'], ['El Achrafiye', 'achrafieh'],
    ['Jounié', 'Jounieh'], ['Dbaye', 'Dbayeh'], ['Jal ed Dib', 'Jal el Dib'],
    ['Fern el Shebbak', 'Furn el Chebbak'], ['Sidon', 'Saida'], ['Sour', 'Tyre'],
    ['Zahlé', 'Zahle'], ['Shweifat', 'Choueifat'], ['Mansouriyeh', 'Mansourieh'],
  ]
  for (const [filed, wanted] of pairs) {
    assert.equal(scoreLocation(filed, wanted, areas), 100, `${filed} ≠ ${wanted}`)
  }
})

test('scoreLocation: the stored "area, city" pair still resolves', () => {
  assert.equal(scoreLocation('Achrafieh, Beirut', 'ashrafiyeh', areas), 100)
  assert.equal(scoreLocation('Hazmieh, Mount Lebanon', 'Hazmiyeh', areas), 100)
})

test('scoreLocation: graded by real distance', () => {
  // Next door is 2 km and surrounding is 4 km, so "nearby" means the next
  // streets rather than the next town. A client open to more than one area
  // lists them; the radius does not guess on their behalf.
  assert.equal(scoreLocation('Badaro', 'Achrafieh', areas), 85)       // 1.3 km
  assert.equal(scoreLocation('Hamra', 'Achrafieh', areas), 75)        // 3.6 km
  assert.equal(scoreLocation('Jal el Dib', 'Achrafieh', areas), LOCATION_EXCLUDE)  // 6.1 km
  assert.equal(scoreLocation('Dbayeh', 'Achrafieh', areas), LOCATION_EXCLUDE)      // 9.6 km
  assert.equal(scoreLocation('Tripoli', 'Achrafieh', areas), LOCATION_EXCLUDE)
  assert.equal(scoreLocation('Saida', 'Jounieh', areas), LOCATION_EXCLUDE)
})

test('scoreLocation: a listing stored as "area, city" is graded by its area', () => {
  // The same two questions the fallback section asks above, but with the
  // gazetteer: Verdun is 1.3 km from Hamra, and Dbayeh is nowhere near it.
  assert.equal(scoreLocation('Hamra, Beirut', 'Verdun', areas), 85)
  assert.equal(scoreLocation('Achrafieh, Beirut', 'Hamra', areas), 75)
  assert.equal(scoreLocation('Dbayeh, Metn', 'Hamra', areas), LOCATION_EXCLUDE)
})

test('scoreLocation: a different caza is not "surrounding" just for being nearby', () => {
  // The old zone table scored all of Metn as 75 against Beirut.
  assert.equal(scoreLocation('Hamra, Beirut', 'Metn', areas), LOCATION_EXCLUDE)
})

test('scoreLocation: a place up the mountain is no longer "surrounding"', () => {
  // The old zone table paired Beirut with the whole Chouf, so a village 35 km
  // away scored the same 75 as Dbayeh.
  assert.equal(scoreLocation('Barouk', 'Achrafieh', areas), LOCATION_EXCLUDE)
})

test('scoreLocation: text the gazetteer cannot place falls back, never crashes', () => {
  assert.equal(scoreLocation('Behind the Old Mill Road', 'Achrafieh', areas), LOCATION_EXCLUDE)
  // The gazetteer places the first comma part, so this is real distance
  // (1.3 km), not the zone fallback.
  assert.equal(scoreLocation('Hamra, Beirut', 'Verdun', areas), 85)
  assert.equal(scoreLocation('Achrafieh', '', areas), 100)
  assert.equal(scoreLocation('', 'Achrafieh', areas), LOCATION_EXCLUDE)
})

test('scoreLocationMulti: every area the client named counts, in any spelling', () => {
  const req = { location: '', locations: ['Ashrafiyeh', 'Jounié', 'Hazmiyeh'] }
  assert.equal(scoreLocationMulti('Achrafieh', req, areas), 100)
  assert.equal(scoreLocationMulti('Hazmieh', req, areas), 100)
  assert.equal(scoreLocationMulti('Jounieh', req, areas), 100)
  assert.equal(scoreLocationMulti('Tripoli', req, areas), LOCATION_EXCLUDE)
})

test('matchProperties: the listing filed under another spelling now shows up', () => {
  const props = [
    prop({ id: 1, title: 'spelled differently', district: '', city: 'Hazmiyeh', price: 300000 }),
    prop({ id: 2, title: 'far away', district: '', city: 'Tripoli', price: 300000 }),
  ]
  const c = client({ budget: 300000, req: { type: 'Apartment', location: 'Hazmieh', beds: 3 } })
  const titles = matchProperties(c, props, MATCH_THRESHOLD, areas).map(r => r.property.title)
  assert.deepEqual(titles, ['spelled differently'])
})

// ── Regions ─────────────────────────────────────────────────────────────────
// Agents name a caza as readily as a town. "Metn" is not a populated place, so
// the place lookup reached a village called El Mtain through the consonant
// skeleton, and every client asking for the Metn stopped matching anything.

test('scoreLocation: a caza means the whole caza, not a village that sounds like it', () => {
  assert.equal(scoreLocation('Dbayeh', 'Metn', areas), 100)
  assert.equal(scoreLocation('Broummana', 'Metn', areas), 100)
  assert.equal(scoreLocation('Mansourieh', 'Metn', areas), 100)
  assert.equal(scoreLocation('Jounieh', 'Keserwan', areas), 100)
  assert.equal(scoreLocation('Deir el Qamar', 'Chouf', areas), 100)
  assert.equal(scoreLocation('Zahle', 'Bekaa', areas), 100)
})

test('scoreLocation: a governorate means every district in it', () => {
  assert.equal(scoreLocation('Achrafieh', 'Beirut', areas), 100)
  assert.equal(scoreLocation('Hamra', 'Beirut', areas), 100)
  assert.equal(scoreLocation('Gemmayzeh', 'Beirut', areas), 100)
})

test('scoreLocation: next to a region counts, far from it does not', () => {
  assert.equal(scoreLocation('Achrafieh', 'Metn', areas), 85)      // minutes away at Sin el Fil
  assert.equal(scoreLocation('Saida', 'Metn', areas), LOCATION_EXCLUDE)
  assert.equal(scoreLocation('Tripoli', 'Metn', areas), LOCATION_EXCLUDE)
  // Measured to the region's nearest edge, not its middle: a governorate is
  // not "nearby" just because one corner of it is.
  assert.equal(scoreLocation('Jounieh', 'Beirut', areas), LOCATION_EXCLUDE)
  assert.equal(scoreLocation('Aaqoura', 'Beirut', areas), LOCATION_EXCLUDE)
  assert.equal(scoreLocation('Barouk', 'Beirut', areas), LOCATION_EXCLUDE)
})

test('scoreLocation: a caza that is also a town still means the town', () => {
  // Aaqoura shares the Jbeil caza but is 30 km up the mountain from Jbeil.
  assert.equal(scoreLocation('Aaqoura', 'Jbeil', areas), LOCATION_EXCLUDE)
  assert.equal(scoreLocation('Amchit', 'Jbeil', areas), 75)     // 3.0 km
  assert.equal(scoreLocation('Hazmieh', 'Baabda', areas), 75)   // 2.2 km
})

test('scoreLocation: a guessed place never decides a match', () => {
  // Only a confident resolution may drive the distance rule; anything fuzzier
  // falls back, because a wrong guess silently excludes real matches.
  assert.notEqual(scoreLocation('Dbayeh', 'Metn', areas), LOCATION_EXCLUDE)
  assert.notEqual(scoreLocation('Bourj Hammoud', 'Metn', areas), LOCATION_EXCLUDE)
})

test('matchProperties: a client who named a caza still gets their matches', () => {
  const props = [
    prop({ id: 1, title: 'in the metn', district: 'Dbayeh', city: 'Metn', price: 300000, type: 'Apartment' }),
    prop({ id: 2, title: 'far south', district: '', city: 'Saida', price: 300000, type: 'Apartment' }),
  ]
  const c = client({ budget: 300000, req: { type: 'Apartment', location: 'Metn', locations: ['Metn'], beds: 3 } })
  assert.deepEqual(matchProperties(c, props, MATCH_THRESHOLD, areas).map(r => r.property.title), ['in the metn'])
})

// ── Explaining a non-match ──────────────────────────────────────────────────

test('explainMatch: a listing that matches has nothing to explain', () => {
  const p = prop({ price: 500000, district: '', city: 'Beirut', type: 'Apartment' })
  const c = client({ type: 'Buyer', budget: 500000, req: { type: 'Apartment', location: 'Beirut', beds: 3 } })
  assert.deepEqual(explainMatch(p, c, areas), [])
})

test('explainMatch: the budget band, in the money the agent sees', () => {
  // Charbel's case: 1,700 m² of land in Batroun on a $100,000 budget.
  const land = prop({ type: 'Land', price: 250000, district: '', city: 'Batroun', beds: 0 })
  const buyer = client({ type: 'Buyer', budget: 100000, req: { type: 'Land', location: 'Batroun', locations: ['Batroun'], beds: 0, size: 1700 } })
  const [reason] = explainMatch(land, buyer, areas).map(r => r.text)
  assert.match(reason, /\$250,000/)
  assert.match(reason, /\$70,000–\$130,000/)
  // Everything else about it is right, so price is the ONLY thing reported.
  assert.equal(explainMatch(land, buyer, areas).length, 1)
})

test('explainMatch: names each blocker in the agent’s words', () => {
  const buyer = client({ type: 'Buyer', budget: 100000, req: { type: 'Land', location: 'Batroun', locations: ['Batroun'], beds: 0 } })
  assert.match(explainMatch(prop({ type: 'Villa', price: 100000, city: 'Batroun', district: '' }), buyer, areas)[0].text, /It.s a villa — they want land/)
  assert.match(explainMatch(prop({ type: 'Land', price: 100000, city: 'Zahle', district: '' }), buyer, areas)[0].text, /Zahle — too far from Batroun/)
  assert.match(explainMatch(prop({ type: 'Land', price: 100000, city: '', district: '' }), buyer, areas)[0].text, /no area on it/)
  assert.match(explainMatch(prop({ type: 'Land', price: 100000, city: 'Batroun', district: '', status: 'Sold' }), buyer, areas)[0].text, /Already sold/)
  const rental = prop({ type: 'Land', transaction: 'For Rent', rent: 900, price: 0, city: 'Batroun', district: '' })
  assert.match(explainMatch(rental, buyer, areas).map(r => r.text).join(' '), /for rent, and they want for sale/)
})

test('nearMisses: the one blocked on price alone comes first', () => {
  const buyer = client({ type: 'Buyer', budget: 100000, req: { type: 'Land', location: 'Batroun', locations: ['Batroun'], beds: 0 } })
  const pool = [
    prop({ id: 1, title: 'wrong type and far', type: 'Villa', price: 400000, city: 'Zahle', district: '' }),
    prop({ id: 2, title: 'right but pricey', type: 'Land', price: 250000, city: 'Batroun', district: '' }),
    prop({ id: 3, title: 'right but far', type: 'Land', price: 100000, city: 'Tripoli', district: '' }),
  ]
  const misses = nearMisses(buyer, pool, areas)
  assert.equal(misses[0].property.title, 'right but pricey')
  assert.equal(misses[0].reasons.length, 1)
  assert.equal(misses.length, 3)
  assert.equal(nearMisses(buyer, pool, areas, 1).length, 1)
})

test('nearMisses: nothing to report when everything matches', () => {
  const p = prop({ price: 500000, district: '', city: 'Beirut', type: 'Apartment' })
  const c = client({ type: 'Buyer', budget: 500000, req: { type: 'Apartment', location: 'Beirut', beds: 3 } })
  assert.deepEqual(nearMisses(c, [p], areas), [])
})

test('a paused client — found a property, or stopped looking — is left out of matching', async () => {
  const { isActiveClient } = await import('./matching.ts')
  const p = prop({ price: 400000, district: 'Hamra', city: 'Beirut', beds: 3, type: 'Apartment' })
  const wants = { budget: 500000, req: { location: 'Beirut', priceMax: 500000, beds: 3, type: 'Apartment' } }
  assert.equal(matchClients(p, [{ ...client(wants), status: 'Searching' }]).length, 1)
  assert.equal(matchClients(p, [{ ...client(wants), status: 'Paused' }]).length, 0)
  // The bot's older word for it counts the same.
  assert.equal(isActiveClient({ status: 'Inactive' }), false)
  assert.equal(isActiveClient({ status: 'Viewing' }), true)
})
