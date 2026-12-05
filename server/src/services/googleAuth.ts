import { google } from "googleapis";

export interface RefreshedToken {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number | null; // Unix timestamp in seconds
}

export type TokenRefresher = (refreshToken: string) => Promise<RefreshedToken>;

export function getOAuth2Client(
  clientId = process.env.GOOGLE_CLIENT_ID,
  clientSecret = process.env.GOOGLE_CLIENT_SECRET,
  redirectUri = process.env.GOOGLE_REDIRECT_URI || "http://localhost:3001/api/auth/callback"
) {
  return new google.auth.OAuth2({
    clientId: clientId || undefined,
    clientSecret: clientSecret || undefined,
    redirectUri,
  });
}

export const defaultTokenRefresher: TokenRefresher = async (
  refreshToken: string
): Promise<RefreshedToken> => {
  const oauth2 = getOAuth2Client();
  oauth2.setCredentials({ refresh_token: refreshToken });
  const { credentials } = await oauth2.refreshAccessToken();

  if (!credentials.access_token) {
    throw new Error("Failed to refresh access token: missing access_token in response");
  }

  return {
    accessToken: credentials.access_token,
    refreshToken: credentials.refresh_token ?? null,
    expiresAt: credentials.expiry_date ? Math.floor(credentials.expiry_date / 1000) : null,
  };
};

export interface LoginResult {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null; // Unix timestamp in seconds
  email: string | null;
}

// ルートが Google OAuth の詳細に依存しないための境界。テストでは偽物に差し替える
export interface AuthClient {
  authorizationUrl(state: string): string;
  // アクセストークンか id_token が欠けていれば null を返す
  exchangeCode(code: string): Promise<LoginResult | null>;
}

type OAuth2Client = ReturnType<typeof getOAuth2Client>;

export function createGoogleAuthClient(
  oauth2: OAuth2Client = getOAuth2Client(),
  clientId = process.env.GOOGLE_CLIENT_ID ?? ""
): AuthClient {
  return {
    authorizationUrl: (state) =>
      oauth2.generateAuthUrl({
        access_type: "offline",
        prompt: "consent",
        scope: ["https://mail.google.com/", "email"],
        state,
      }),
    async exchangeCode(code) {
      const { tokens } = await oauth2.getToken(code);
      if (!tokens.access_token || !tokens.id_token) return null;

      // id_token を署名検証してメールアドレスを取得
      const ticket = await oauth2.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      return {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? null,
        expiresAt: tokens.expiry_date ? Math.floor(tokens.expiry_date / 1000) : null,
        email: ticket.getPayload()?.email ?? null,
      };
    },
  };
}
