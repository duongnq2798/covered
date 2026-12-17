/** Fixed invite tokens the passkey e2e opens (43 url-safe characters each). No imports, so Playwright specs can import it without loading the engine. */
export const E2E_INVITES = {
  open: "e2e-open-invite".padEnd(43, "0"),
  expired: "e2e-expired-invite".padEnd(43, "0"),
  used: "e2e-used-invite".padEnd(43, "0"),
  /** Staff of another agency (E2E_OTHER_AGENCY): signed in, but never allowed to read the closed listener's Boards (403). */
  otherAgency: "e2e-other-agency-invite".padEnd(43, "0"),
} as const;

/** The sandbox of the otherAgency invite: an agency with no campaigns of its own. */
export const E2E_OTHER_AGENCY = "e2e_other_agency";
/** The e2e server's second listener (E2E_PORT + 1) serves the same campaigns as an agency would: closed without its session. */
export const E2E_CLOSED_PORT_OFFSET = 1;
