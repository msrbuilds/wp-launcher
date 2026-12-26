import { describe, expect, it } from 'vitest';
import { readInvitationResponse } from './invitation';

describe('invitation responses', () => {
  it('preserves the success message for a resend', async () => {
    const response = Response.json({ message: 'Invitation resent', resent: true });
    await expect(readInvitationResponse(response)).resolves.toBe('Invitation resent');
  });

  it('prefers the API error when provided', async () => {
    const response = Response.json({ error: 'Check SMTP settings' }, { status: 502 });
    await expect(readInvitationResponse(response)).rejects.toThrow('Check SMTP settings');
  });

  it('provides delivery guidance for a proxy error page', async () => {
    const response = new Response('<!DOCTYPE html><title>Bad gateway</title>', { status: 502 });
    await expect(readInvitationResponse(response)).rejects.toThrow(/502.*email settings/);
  });

  it('never treats an HTML redirect or empty response as a sent invite', async () => {
    for (const response of [new Response('<!DOCTYPE html>'), new Response(null, { status: 204 })]) {
      await expect(readInvitationResponse(response)).rejects.toThrow(/before retrying/);
    }
  });
});
