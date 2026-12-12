import { businessDateAt, eligibleThroughDate } from './netco-time.js';

describe('NetCo business-date scheduling', () => {
  it('only makes the previous business date eligible at the configured cutoff', () => {
    const options = { uploadTime: '02:00', timeZone: 'UTC' };

    expect(
      eligibleThroughDate(new Date('2026-12-10T01:59:00.000Z'), options),
    ).toBe('2026-12-08');
    expect(
      eligibleThroughDate(new Date('2026-12-10T02:00:00.000Z'), options),
    ).toBe('2026-12-09');
  });

  it('uses the business timezone rather than the API host timezone', () => {
    expect(
      businessDateAt(new Date('2026-12-09T22:30:00.000Z'), 'Africa/Cairo'),
    ).toBe('2026-12-10');
  });
});
