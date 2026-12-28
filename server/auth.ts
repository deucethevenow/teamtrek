import { createClerkClient, verifyToken } from '@clerk/backend';

export interface Identity { clerkId: string; email: () => Promise<string | null> }
export interface Auth {
  publishableKey: string;
  /** Who sent this request? null = not signed in (or a bad/expired token). */
  identify(token: string | undefined): Promise<Identity | null>;
}

/**
 * Clerk proves who someone is. Which emails are allowed, and which walker they
 * are, is decided by our own server (see app.ts), not by Clerk settings.
 */
export const createClerkAuth = (o: {
  publishableKey?: string; secretKey?: string; appUrl?: string;
  /** Tests only: verify against a local key and skip Clerk's API */
  jwtKey?: string; lookupEmail?: (clerkId: string) => Promise<string | null>;
}): Auth | undefined => {
  if (!o.publishableKey || !o.secretKey) return undefined;
  const clerk = createClerkClient({ secretKey: o.secretKey, publishableKey: o.publishableKey, telemetry: { disabled: true } });
  const lookup = o.lookupEmail ?? (async (id) => {
    const mail = (await clerk.users.getUser(id)).primaryEmailAddress;
    return mail?.verification?.status === 'verified' ? mail.emailAddress : null;
  });
  return {
    publishableKey: o.publishableKey,
    async identify(token) {
      if (!token) return null;
      try {
        const claims = await verifyToken(token, {
          secretKey: o.secretKey, jwtKey: o.jwtKey,
          authorizedParties: o.appUrl ? [o.appUrl] : undefined, // tokens made for other sites don't work here
        });
        return claims.sub ? { clerkId: claims.sub, email: () => lookup(claims.sub) } : null;
      } catch (err: any) {
        console.warn('Sign-in token rejected:', err?.reason ?? err?.message);
        return null;
      }
    },
  };
};
