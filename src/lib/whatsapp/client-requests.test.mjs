import { test } from 'node:test'
import assert from 'node:assert/strict'
import { requestSummary, samePerson, pickOneMessage } from './client-requests.ts'

const georges = [
  { id: 301, 'Client Name': 'Georges Azar', 'client phone': '+961 3 458 662', payment_terms: 'For Sale', 'prefered-location': 'Samaya, Kaslik', budget_max: 70000, status: 'Searching', notes: JSON.stringify({ req: { type: 'Shop' } }) },
  { id: 302, 'Client Name': 'Georges Azar', 'client phone': '03 458662', payment_terms: 'For Sale', 'prefered-location': 'Zouk, Sarba, Jounieh', budget_max: 70000, status: 'Searching', notes: JSON.stringify({ req: { type: 'Shop' } }) },
]

test('each request is named by what it asks for', () => {
  assert.equal(requestSummary(georges[0]), '#301 · Buy · Shop · Samaya, Kaslik · $70,000')
  assert.equal(requestSummary({ id: 9, payment_terms: 'For Rent', 'prefered-location': 'Kaslik', budget_max: 450, status: 'Paused', notes: '{}' }), '#9 · Rent · Kaslik · $450/mo · paused')
})

test('same person: same name, or same phone however it is written', () => {
  assert.equal(samePerson(georges), true)
  assert.equal(samePerson([{ 'Client Name': 'Rita Haddad', 'client phone': '' }, { 'Client Name': 'Rita  haddad', 'client phone': '' }]), true)
  assert.equal(samePerson([{ 'Client Name': 'Rita Haddad', 'client phone': '03 111 222' }, { 'Client Name': 'Rita Khoury', 'client phone': '+961 3 111 222' }]), true)
  // Two different Ritas.
  assert.equal(samePerson([{ 'Client Name': 'Rita Haddad', 'client phone': '03 111 222' }, { 'Client Name': 'Rita Khoury', 'client phone': '70 999 888' }]), false)
  // Same name, different numbers: two people called Joe Khoury.
  assert.equal(samePerson([{ 'Client Name': 'Joe Khoury', 'client phone': '03 111 222' }, { 'Client Name': 'Joe Khoury', 'client phone': '70 999 888' }]), false)
})

test('one person with two requests: asked which, by number', () => {
  const msg = pickOneMessage(georges, 'Georges Azar', r => String(r['Client Name']), () => true)
  assert.match(msg, /^Georges Azar has 2 requests:/)
  assert.match(msg, /#301 · Buy · Shop · Samaya, Kaslik/)
  assert.match(msg, /#302 · Buy · Shop · Zouk, Sarba, Jounieh/)
  assert.match(msg, /e\.g\. #301/)
})

test('different people: listed, and another agent\'s client stays hidden', () => {
  const rows = [
    { id: 1, 'Client Name': 'Joe Khoury', 'client phone': '1', payment_terms: 'For Sale', 'prefered-location': 'Achrafieh', budget_max: 300000, notes: '{}' },
    { id: 2, 'Client Name': 'Joe Khoury', 'client phone': '2', payment_terms: 'For Rent', 'prefered-location': 'North', budget_max: 800, notes: '{}' },
  ]
  const msg = pickOneMessage(rows, 'Joe', r => r.id === 2 ? 'Client #2' : String(r['Client Name']), r => r.id === 1)
  assert.match(msg, /^2 clients match "Joe":/)
  assert.match(msg, /#1 · Buy · Achrafieh/)
  assert.match(msg, /Client #2 \(another agent's client\) — North/)
  assert.doesNotMatch(msg, /\$800/)
})
