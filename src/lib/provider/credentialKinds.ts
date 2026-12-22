/** The three credential kinds. Kept tiny so route options can import them without the full credentials module. */
export type CredentialKind = "education" | "experience" | "certificates";
export const credentialItems: readonly CredentialKind[] = [
  "education",
  "experience",
  "certificates",
];
