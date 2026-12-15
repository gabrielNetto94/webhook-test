import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/cn';
import {
  filterCapturedRequests,
  formatBytes,
  formatFullDateTime,
  formatShortTime,
} from '@/lib/format';
import type { CapturedRequest } from '@/lib/types';

function makeRequest(overrides: Partial<CapturedRequest>): CapturedRequest {
  return {
    id: 'req-1',
    seq: 1,
    binId: '11111111-1111-4111-8111-111111111111',
    method: 'POST',
    subpath: '/webhooks/stripe',
    url: 'http://localhost:3000/hook/11111111-1111-4111-8111-111111111111/webhooks/stripe',
    queryParams: [['source', 'billing']],
    headers: [['x-stripe-signature', 't=123,v1=abc']],
    contentType: 'application/json',
    bodyType: 'json',
    body: '{"event":"invoice.paid","amount":4990}',
    sizeBytes: 38,
    ip: '127.0.0.1',
    userAgent: 'Stripe/1.0',
    receivedAt: '2026-06-15T14:30:05.000Z',
    ...overrides,
  };
}

describe('UI utility helpers', () => {
  it('joins truthy class names with cn()', () => {
    expect(cn('px-2', false, null, undefined, 'py-1', 'text-xs')).toBe(
      'px-2 py-1 text-xs'
    );
    expect(cn(false, undefined, null)).toBe('');
  });

  it('formats byte sizes cleanly across B, KB, and MB ranges', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(2560)).toBe('2.5 KB');
    expect(formatBytes(1_048_576)).toBe('1.00 MB');
  });

  it('handles valid and invalid ISO timestamps gracefully', () => {
    expect(formatShortTime('not-a-date')).toBe('not-a-date');
    expect(formatFullDateTime('not-a-date')).toBe('not-a-date');
    expect(formatShortTime('2026-06-15T14:30:05.000Z')).toMatch(
      /^\d{2}:\d{2}:\d{2}$/
    );
  });

  it('filters captured requests by method, subpath, body, headers, and query params', () => {
    const reqStripe = makeRequest({ id: 'req-stripe', seq: 2 });
    const reqGithub = makeRequest({
      id: 'req-github',
      seq: 1,
      method: 'GET',
      subpath: '/events/github',
      url: 'http://localhost:3000/hook/11111111-1111-4111-8111-111111111111/events/github?repo=inspector',
      queryParams: [['repo', 'inspector']],
      headers: [['x-github-event', 'push']],
      bodyType: 'empty',
      body: null,
      sizeBytes: 0,
    });
    const all = [reqStripe, reqGithub];

    expect(filterCapturedRequests(all, '', 'ALL')).toHaveLength(2);
    expect(filterCapturedRequests(all, '', 'GET').map((r) => r.id)).toEqual([
      'req-github',
    ]);
    expect(
      filterCapturedRequests(all, 'invoice.paid', 'ALL').map((r) => r.id)
    ).toEqual(['req-stripe']);
    expect(
      filterCapturedRequests(all, 'x-github-event', 'ALL').map((r) => r.id)
    ).toEqual(['req-github']);
    expect(
      filterCapturedRequests(all, 'inspector', 'ALL').map((r) => r.id)
    ).toEqual(['req-github']);
    expect(filterCapturedRequests(all, 'billing', 'GET')).toEqual([]);
  });
});
