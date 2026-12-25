/** Security settings for the PROTOTYPE login. Change a number here and the whole app follows. */
export const IDLE_TIMEOUT_MINUTES = 15;
export const TOKEN_LIFETIME_HOURS = 12;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_SECONDS = 60;

/**
 * Shows the demonstration accounts on the login screen. Set to false for anything beyond a demo.
 * Even then, this login is NOT real security (see the Mentor Defense Sheet in AuthContext.tsx).
 */
export const SHOW_DEMO_CREDENTIALS = true;
