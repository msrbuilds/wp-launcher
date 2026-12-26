// A proxy may replace the API's JSON delivery error with its own HTML page.
export async function readInvitationResponse(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  if (!response.ok && typeof body?.error === 'string' && body.error.trim()) {
    throw new Error(body.error);
  }
  if (response.ok && typeof body?.message === 'string' && body.message.trim()) {
    return body.message;
  }

  if (response.status === 502) {
    throw new Error('Could not confirm invitation delivery (HTTP 502). Check the panel’s email settings and API logs.');
  }
  throw new Error(`Could not confirm the invitation (HTTP ${response.status}). Refresh the users list before retrying.`);
}
