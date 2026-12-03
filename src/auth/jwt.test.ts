import { expect, it } from "vitest";
import { chatgptAccountId } from "./jwt.js";

const claim = "https://api.openai.com/auth";
const jwt = (payload: unknown) =>
  `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.unverified`;

it("extracts a string account ID without verifying the signature", () => {
  expect(chatgptAccountId(jwt({ [claim]: { chatgpt_account_id: "account-123" } }))).toBe(
    "account-123",
  );
});

it.each([
  "opaque",
  "header.!!!.sig",
  "header.bm90IGpzb24.sig",
  jwt({}),
  jwt({ [claim]: { chatgpt_account_id: 42 } }),
])("returns null for invalid or missing account metadata (%s)", (token) =>
  expect(chatgptAccountId(token)).toBeNull(),
);
