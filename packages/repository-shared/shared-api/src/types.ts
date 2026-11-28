export interface ApiError {
  code: string;
  message: string;
}

export interface ApiErrorResponse {
  error: ApiError;
  requestId?: string;
}

export interface ApiSuccessResponse<T> {
  data: T;
  requestId?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor?: string;
}

/**
 * Authentication & Account Security Core Interfaces
 * Shared contract across Web (websites/music) and Mobile (apps/android).
 */
export interface AuthUserIdentity {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  providerIds: string[];
}

export interface AccountSecurityStatus {
  emailVerified: boolean;
  mfaEnrolled: boolean;
  providerType: "google" | "password" | "custom" | "anonymous";
  lastSignInTimestamp?: number | null;
  creationTimestamp?: number | null;
  isSecurityKeyRegistered: boolean;
  hasLocalPrivateKey: boolean;
}

export interface DeviceSessionInfo {
  id: string;
  name: string;
  platform: "web" | "android" | "ios" | "unknown";
  isCurrent: boolean;
  lastActiveTimestamp?: number;
}

/**
 * End-to-End Cryptography Interfaces
 * Follows Libsodium X25519 authenticated encryption standards.
 */
export interface E2EEKeys {
  publicKey: string; // Base64 X25519 public key
  privateKey: string; // Base64 X25519 private key
  mnemonic?: string; // BIP39 12-word recovery mnemonic
}

export interface E2EEEncryptedPayload {
  ciphertext: string; // Base64
  nonce: string; // Base64
  ephemeralPublicKey: string; // Base64
}

export interface E2EEDualEncryptedMessage {
  recipientCiphertext: string;
  recipientNonce: string;
  recipientEphemeralPublicKey: string;
  senderCiphertext?: string;
  senderNonce?: string;
  senderEphemeralPublicKey?: string;
}

export interface E2EERecoveryResult {
  success: boolean;
  publicKey?: string;
  error?: string;
}
