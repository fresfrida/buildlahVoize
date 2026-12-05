import { GoogleAuth } from "google-auth-library";
import { PROJECT_ID } from "./config.js";

const auth = new GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/cloud-platform"],
});

/**
 * Returns authenticated headers for Vertex AI REST calls using ADC (no hardcoded keys).
 */
export async function getVertexHeaders(): Promise<Record<string, string>> {
  const client = await auth.getClient();
  const tokenRes = await client.getAccessToken();
  const token = typeof tokenRes === "string" ? tokenRes : tokenRes?.token;
  if (!token) {
    throw new Error("Failed to acquire Google Cloud access token via ADC");
  }
  return {
    Authorization: `Bearer ${token}`,
    "x-goog-user-project": PROJECT_ID,
    "Content-Type": "application/json",
  };
}
