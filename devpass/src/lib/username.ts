/** GitHub login rules (shared by client and server): alphanumerics or single hyphens, max 39. */
export const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
