import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operationsDemoData } from '../scripts/lib/operations-demo-data.mjs';
const day = Date.parse('2026-10-15T00:00:00+04:00'),
  hour = 3600000;
test('demo bookings precede slots and most tickets flow through recorded operators', () => {
  const rows = operationsDemoData(day, day + 18 * hour);
  assert.equal(rows.length, 36);
  assert.equal(rows.filter((row) => row.status === 'completed').length, 27);
  assert.equal(rows.filter((row) => row.status === 'cancelled').length, 3);
  assert.equal(rows.filter((row) => row.status === 'no_show').length, 2);
  for (const row of rows) {
    assert.ok(row.createdAt < row.slotStart);
    assert.ok(row.slotEnd > row.slotStart);
    if (row.status === 'completed') {
      assert.ok(row.events.some((event) => event.status === 'called'));
      assert.ok(row.sessions.length > 0);
      assert.ok(row.completedAt > row.serviceStart);
    }
  }
  for (const operator of ['alex', 'maria', 'sam']) {
    const sessions = rows
      .flatMap((row) => row.sessions)
      .filter((session) => session.operator === operator)
      .sort((a, b) => a.start - b.start);
    for (let i = 1; i < sessions.length; i++) assert.ok(sessions[i - 1].end <= sessions[i].start);
  }
  assert.equal(rows.find((row) => row.n === 6).sessions.length, 2);
});
test('midday fixtures contain future bookings but no future service facts', () => {
  const observed = day + 11 * hour;
  const rows = operationsDemoData(day, observed);
  assert.ok(rows.some((row) => row.slotStart > observed && row.status === 'waiting'));
  for (const row of rows) {
    assert.ok(row.createdAt <= observed);
    assert.ok(row.events.every((event) => event.at <= observed));
    assert.ok(
      row.sessions.every(
        (session) => session.start <= observed && (session.end === null || session.end <= observed),
      ),
    );
  }
});
