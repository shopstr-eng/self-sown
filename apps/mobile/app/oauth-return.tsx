import { Redirect } from "expo-router";

// Authentication is completed only by the initiating browser session, which
// holds the verifier in memory. A separately opened link cannot sign anyone in.
export default function OAuthReturnScreen() {
  return <Redirect href="/sign-in" />;
}
