/** Published in .dev.vars.example, so it must never protect a real installation. */
export const EXAMPLE_APP_SECRET = "ganti-dengan-nilai-acak-minimal-32-karakter";
const MIN_SECRET_LENGTH = 32;

/** Returns why APP_SECRET cannot be used, or null when it is valid. Never includes the value. */
export function appSecretProblem(secret: string | undefined): string | null {
  if (!secret?.trim()) return "APP_SECRET is not set";
  if (secret === EXAMPLE_APP_SECRET) return "APP_SECRET still has the example value";
  if (secret.length < MIN_SECRET_LENGTH) return `APP_SECRET is shorter than ${MIN_SECRET_LENGTH} characters`;
  return null;
}

export interface AppEnv {
  Bindings: Env & {
    /** "true" prints one-time codes to the console, for requests to a local address only. */
    LOCAL_OTP_LOG?: string;
  };
  Variables: {
    requestId: string;
    /** Set once a session is verified. Anonymous requests leave it undefined. */
    auth?: {
      user: {
        id: string;
        name: string;
        email: string;
        emailVerified: boolean;
        image?: string | null;
        createdAt: Date;
        role?: string | null;
        username?: string | null;
        mustChangePassword?: boolean | null;
      };
      session: { id: string; createdAt: Date };
    };
  };
}
