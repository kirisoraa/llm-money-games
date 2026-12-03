/** Read account metadata only; this does not authenticate the token or its claims. */
export function chatgptAccountId(accessToken: string): string | null {
  const parts = accessToken.split(".");
  const payload = parts[1];
  if (parts.length !== 3 || !payload || !/^[\w-]+$/.test(payload)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const accountId: unknown = claims?.["https://api.openai.com/auth"]?.chatgpt_account_id;
    return typeof accountId === "string" ? accountId : null;
  } catch {
    return null;
  }
}
